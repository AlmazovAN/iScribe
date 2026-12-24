import type {TranscriptSegment} from '@yourdevice/engine';
import type {AudioWindow} from './recognitionProgress';
import {absoluteSegments,type Job} from './jobs';
import {formatTime} from './formatTranscript';
import {inspectRawAsr,AsrQualityError,type AsrWindowQuality} from './ml/asrQuality';
import {CheckpointIntegrityError} from './checkpointManager';

export const ASR_AHEAD=8;
export type SavedResult={segments:TranscriptSegment[];quality:AsrWindowQuality;elapsedMs:number};
type Entry={start:number;end:number;attempts:number;result?:SavedResult;gap?:boolean};
export type AsrQueue=Record<number,Entry>;
export function partialTranscript(job:Job){
 const rows=[...job.segments];
 const entries=Object.entries(job.asrQueue??{});
 const last=entries.reduce((max,[key])=>Math.max(max,Number(key)),-1);
 for(const [key,item] of entries){
  if(item.result)rows.push(...item.result.segments);
  else if(item.gap||Number(key)<last){
   const start=item.start/16000+(Number(key)?2.5:0);
   const end=item.end/16000-(item.end===Math.round((job.duration??0)*16000)?0:2.5);
   rows.push({start,end,text:'[Пропуск '+formatTime(start)+' – '+formatTime(end)+']'});
  }
 }
 return rows.sort((a,b)=>a.start-b.start);
}

// A stale tab may not erase an independently committed result or rewind
// an attempt. Promotion to the ordered transcript is the only removal.
export function assertQueueForward(old:Pick<Job,'asrQueue'>|undefined,next:Job){
 if(next.asrComplete&&next.asrQueue)throw new CheckpointIntegrityError();
 for(const [key,r] of Object.entries(old?.asrQueue??{})){
  const i=Number(key),after=next.asrQueue?.[i];
  if(i<next.nextWindow){
   if(!r.result||after)throw new CheckpointIntegrityError();
  }else if(!after||after.start!==r.start||after.end!==r.end||
    (!r.gap&&after.attempts<r.attempts)||(r.result&&JSON.stringify(r.result)!==JSON.stringify(after.result)))
   throw new CheckpointIntegrityError();
 }
}

export type QueueHost={
 windows:AudioWindow[];first:number;prior?:AsrQueue;
 read:(index:number)=>Promise<Float32Array>;
 save:(queue:AsrQueue)=>Promise<void>;
 publish:(index:number,result:SavedResult,remaining:AsrQueue)=>Promise<void>;
 infer:(index:number,pcm:Float32Array,attempt:number,ahead:boolean,lane?:import('./gigaPool').GigaLane)=>Promise<{segments:TranscriptSegment[];elapsedMs:number}|undefined>;
 check:()=>void;canAhead:(i:number)=>Promise<boolean>;
};
// Only publish contiguous windows to append-only ASR chunks. A completed
// out-of-order result is durable before scheduling another GPU window.
export async function recoverAsrQueue(host:QueueHost){
 const {windows,first,prior}=host;
 let queue:AsrQueue={...prior},cursor=first;
 const entry=(i:number,attempts:number):Entry=>({start:windows[i].start,end:windows[i].end,attempts});
 for(const [key,r] of Object.entries(queue)){
  const i=Number(key),w=windows[i];
  if(!r||!w||String(i)!==key||i<first||r.start!==w.start||r.end!==w.end||!Number.isInteger(r.attempts)||r.attempts<1||r.attempts>4||
    (r.result&&(!Array.isArray(r.result.segments)||r.result.quality?.invalidSegments!==0||r.gap||
      r.result.segments.some(s=>!s||typeof s.text!=='string'||!Number.isFinite(s.start)||!Number.isFinite(s.end)||
       s.start<w.start/16000||s.end<s.start||s.end>w.end/16000+1))))throw new CheckpointIntegrityError();

 }
 if(!prior)queue[first]=entry(first,1);
 async function save(i:number,r:Entry){
  queue={...queue,[i]:r};
  await host.save(queue);host.check();
 }
 async function run(i:number,pcm:Float32Array,ahead=false){
  host.check();
  const attempt=(queue[i]?.attempts??0)+1;
  await save(i,entry(i,attempt));
  const output=await host.infer(i,pcm,attempt,ahead);
  if(!output)return false;
  const quality=inspectRawAsr(output.segments,pcm);
  if(quality.invalidSegments)throw new AsrQualityError();
  const segments=absoluteSegments(output.segments,windows[i]);
  await save(i,{...entry(i,attempt),result:{segments,quality,elapsedMs:output.elapsedMs}});
  return true;
 }
 for(let i=first;i<windows.length;i++){
  host.check();
  if(!queue[i]?.result){
   // Only an explicit later run may restart an exhausted window.
   if(prior?.[i]?.gap)queue={...queue,[i]:entry(i,0)};
   const pcm=await host.read(i);
   while(!queue[i]?.result&&queue[i]?.attempts!==4){
    const attempt=(queue[i]?.attempts??0)+1;
    if(attempt%2!==0){await run(i,pcm);continue}
    // WASM owns i. Stop dispatching as soon as it settles. A GPU request
    // already in flight must finish before the GPU can retry i.
    let stop=false;
    const retry=run(i,pcm).finally(()=>{stop=true});
    const ahead=async()=>{
     for(let j=i+1;!stop&&j<windows.length&&j<=i+ASR_AHEAD;j++){
      if(queue[j]?.result)continue;
      if(queue[j]||!await host.canAhead(j)||stop)break;
      const next=await host.read(j);
      if(stop||!await run(j,next,true))break;
     }
    };
    const results=await Promise.allSettled([retry,ahead()]);
    for(const result of results)if(result.status==='rejected')throw result.reason;
   }
   if(!queue[i]?.result)await save(i,{...entry(i,4),gap:true});
  }
  while(queue[cursor]?.result){
   const result=queue[cursor].result!;
   queue={...queue};delete queue[cursor];
   await host.publish(cursor++,result,queue);
  }
  if(!Object.keys(queue).length)return cursor;
  if(cursor>i)i=cursor-1;
 }
 return cursor;
}
