import {absoluteSegments} from './jobs';
import {ASR_AHEAD,type AsrQueue,type QueueHost} from './asrQueue';
import {AsrQualityError,inspectRawAsr} from './ml/asrQuality';

export type GigaLane='webgpu'|'webgpu2'|'wasm'|'wasm2';
export const isGpuLane=(lane:GigaLane):boolean=>lane==='webgpu'||lane==='webgpu2';
export type GigaPool={lanes:GigaLane[];canStart:()=>boolean;end:number};

// One coordinator owns the decoder and all IndexedDB writes. Only inference
// runs concurrently. Every dispatched index is reserved before it can run.
export async function runGigaPool(host:QueueHost,pool:GigaPool){
 const {windows,first}=host;
 let cursor=first,next=first,queue:AsrQueue={},drain=false;
 type Output=Awaited<ReturnType<QueueHost['infer']>>;
 type Completion={lane:GigaLane;i:number;pcm:Float32Array}&({output:Output}|{error:unknown});
 const pending=new Map<GigaLane,Promise<Completion>>();
 let retry:{i:number;pcm:Float32Array}|undefined;
 async function dispatch(lane:GigaLane,i:number,pcm:Float32Array,attempt:number){
  const {start,end}=windows[i];
  queue={...queue,[i]:{start,end,attempts:attempt}};
  await host.save(queue);host.check();
  pending.set(lane,host.infer(i,pcm,attempt,false,lane).then(
   output=>({lane,i,pcm,output}),error=>({lane,i,pcm,error})
  ));
 }
 for(;;){
  host.check();
  for(const lane of pool.lanes){
   if(drain||!pool.canStart())break;
   if(pending.has(lane))continue;
   if(retry&&!isGpuLane(lane)){
    const {i,pcm}=retry;retry=undefined;
    await dispatch(lane,i,pcm,2);
   }else if(next<pool.end&&next<=cursor+ASR_AHEAD){
    const i=next++;
    const pcm=await host.read(i);
    host.check();
    await dispatch(lane,i,pcm,1);
   }
  }
  if(!pending.size)return cursor;
  const completed=await Promise.race(pending.values());
  host.check();
  if('error' in completed)throw completed.error;
  const {lane,i,pcm,output}=completed;
  pending.delete(lane);
  if(!output){
   // A GPU miss goes to the first free CPU. A second fault drains the
   // pool and leaves durable reservations to the normal recovery queue.
   if(isGpuLane(lane)&&!retry&&!drain)retry={i,pcm};
   else drain=true;
   continue;
  }
  const quality=inspectRawAsr(output.segments,pcm);
  if(quality.invalidSegments)throw new AsrQualityError();
  const result={segments:absoluteSegments(output.segments,windows[i]),quality,elapsedMs:output.elapsedMs};
  queue={...queue,[i]:{...queue[i],result}};
  await host.save(queue);host.check();
  while(queue[cursor]?.result){
   const ready=queue[cursor].result!;
   queue={...queue};delete queue[cursor];
   await host.publish(cursor++,ready,queue);
  }
 }
}
