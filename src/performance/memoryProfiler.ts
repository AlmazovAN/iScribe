// MEM-01: bounded, opt-in, page-session telemetry. Never retain tensors/audio.
export const MEMORY_LIMIT=8192;
export type MemoryFields={worker?:number;role?:'engine'|'ffmpeg';window?:number;bytes?:number|null;pcmBytes?:number;loadedBytes?:number;totalBytes?:number;wasmBinaryBytes?:number|null;wasmHeapBytes?:number|null;workerHeapBytes?:number|null;gpuTensorBytes?:number|null;cpuTensorBytes?:number|null;gpuTensorCount?:number;cpuTensorCount?:number;unknownTensorCount?:number;cpuEmptyTensorCount?:number;cpuNonemptyTensorCount?:number;encoderCalls?:number;encoderGpuBytes?:number|null;encoderCpuBytes?:number|null;encoderUnknownCount?:number;batchAttempts?:number;batchAccepted?:number;batchFallbacks?:number;batchCalibrations?:number;batchSingleCalls?:number;batchMs?:number;batchSingleMs?:number;calls?:number};
export type MemoryPoint=MemoryFields&{atMs:number;event:string;mainHeapBytes:number|null;activeWorkers:number};
export function memoryRequested(hash=typeof location==='undefined'?'':location.hash):boolean{return new URLSearchParams(hash.replace(/^#/,'')).get('memory-profile')==='1'}
export function heapBytes():number|null{
 try{const value=(performance as Performance&{memory?:{usedJSHeapSize?:number}}).memory?.usedJSHeapSize;return typeof value==='number'&&Number.isSafeInteger(value)&&value>=0?value:null}catch{return null}
}
export class MemoryTimeline{
 private points:MemoryPoint[]=[];
 private head=0;
 private dropped=0;
 constructor(private readonly limit=MEMORY_LIMIT){if(!Number.isSafeInteger(limit)||limit<1)throw new Error('Invalid memory limit')}
 push(point:MemoryPoint){if(this.points.length<this.limit)this.points.push(point);else{this.points[this.head]=point;this.head=(this.head+1)%this.limit;this.dropped++}}
 snapshot(){return {dropped:this.dropped,points:[...this.points.slice(this.head),...this.points.slice(0,this.head)].map(p=>({...p}))}}
}
const enabled=memoryRequested();
const timeline=new MemoryTimeline();
const workers=new WeakMap<object,{id:number;role:'engine'|'ffmpeg'}>();
let nextWorker=0,activeWorkers=0,started=false;
let logging=true;
export function setMemoryLogging(value:boolean){logging=value}
export function memoryEnabled(){return enabled&&logging}
export function memoryMark(event:string,fields:MemoryFields={},atMs=Date.now()){
 if(!enabled||!logging)return;
 try{timeline.push({...fields,event,atMs,mainHeapBytes:heapBytes(),activeWorkers})}catch{/* telemetry must never fail work */}
}
export function startMemoryProfiler(){
 if(!enabled||started)return;
 started=true;memoryMark('app-open');setInterval(()=>memoryMark('sample'),1000);
}
export function memoryWorkerCreated(worker:object,role:'engine'|'ffmpeg'){
 if(!enabled||workers.has(worker))return;
 const id=++nextWorker;workers.set(worker,{id,role});activeWorkers++;memoryMark('worker-created',{worker:id,role});
}
export function memoryWorkerRetired(worker:object){
 if(!enabled)return;
 const info=workers.get(worker);if(!info)return;
 workers.delete(worker);activeWorkers--;memoryMark('worker-terminate-requested',{worker:info.id,role:info.role});
}
const numericKeys=['bytes','pcmBytes','loadedBytes','totalBytes','wasmBinaryBytes','wasmHeapBytes','workerHeapBytes','gpuTensorBytes','cpuTensorBytes','gpuTensorCount','cpuTensorCount','unknownTensorCount','cpuEmptyTensorCount','cpuNonemptyTensorCount','encoderCalls','encoderGpuBytes','encoderCpuBytes','encoderUnknownCount','batchAttempts','batchAccepted','batchFallbacks','batchCalibrations','batchSingleCalls','batchMs','batchSingleMs','calls'] as const;
const workerEvents=new Set(['runtime-binary','worker-sample','decoder-window','ffmpeg-ready','ffmpeg-output','model-file-header','speaker-segmentation-ready','speaker-embedding-ready','speaker-pass-start','speaker-pass-end','speaker-batch']);
export function memoryWorkerMessage(worker:object,value:unknown){
 if(!enabled||!value||typeof value!=='object')return;
 const data=value as Record<string,unknown>,info=workers.get(worker);
 if(!info||data.type!=='iscribe:memory-sample'||typeof data.event!=='string'||!workerEvents.has(data.event))return;
 const fields:MemoryFields={worker:info.id,role:info.role};
 for(const key of numericKeys){const v=data[key];if(v===null||typeof v==='number'&&Number.isSafeInteger(v)&&v>=0)Object.assign(fields,{[key]:v})}
 // Worker timestamp is UTC epoch milliseconds; host heap sampled on receipt.
 const at=typeof data.atMs==='number'&&Number.isFinite(data.atMs)&&Math.abs(data.atMs-Date.now())<86400000?data.atMs:Date.now();
 memoryMark(data.event,fields,at);
}
export function memoryReport(){
 if(!enabled)return undefined;
 memoryMark('export');
 return {schema:'iscribe.memory.v1',scope:'current-page-session (may include other jobs)',...timeline.snapshot(),limitations:[
 'mainHeapBytes is Chromium main realm JS heap, sampled on host receipt; Worker JS heap is separately sampled only when exposed, otherwise null.',
 'Active workers count instrumented engine and FFmpeg Worker API lifecycle only; terminate requested is not OS reclamation.',
 'Tensor bytes are logical shape-derived KV and encoder output bytes at individual forward boundaries, not allocations or all live tensors; GPU and CPU may alias. Empty/nonempty CPU KV counts are per-call peaks, not cumulative transfer counts.',
 'WASM binary size is not linear memory; FFmpeg heap only when exposed. ORT linear heap, native allocations, actual GPU residency and global live tensors unavailable.',
 'Model-file-header is declared uncompressed response length when available, not actual resident weight bytes or network traffic.',
 'Samples are approximate and may be throttled; align external system samples by UTC epoch; do not sum overlapping memory counters.'
 ]};
}
type TensorFootprint={gpuTensorBytes:number|null;cpuTensorBytes:number|null;gpuTensorCount:number;cpuTensorCount:number;unknownTensorCount:number;cpuEmptyTensorCount:number;cpuNonemptyTensorCount:number};
const widths:Record<string,number>={float64:8,float32:4,float16:2,bfloat16:2,int64:8,uint64:8,int32:4,uint32:4,int16:2,uint16:2,int8:1,uint8:1,bool:1,int4:0.5,uint4:0.5};
export function tensorFootprint(result:unknown,encoder=false):TensorFootprint{
 let gpu=0,cpu=0,gpuTensorCount=0,cpuTensorCount=0,unknownTensorCount=0,cpuEmptyTensorCount=0,cpuNonemptyTensorCount=0,gpuUnknown=false,cpuUnknown=false;
 const seen=new Set<object>();
 if(result&&typeof result==='object')for(const [key,value] of Object.entries(result)){
  if(!(encoder?key==='encoder_outputs':key.startsWith('present'))||!value||typeof value!=='object'||seen.has(value))continue;
  seen.add(value);
  try{
   const t=value as {location?:string;type?:string;dims?:unknown};
   const g=t.location==='gpu-buffer',c=t.location==='cpu'||t.location==='cpu-pinned';
   if(!g&&!c){unknownTensorCount++;continue}
   if(g)gpuTensorCount++;else cpuTensorCount++;
   const width=typeof t.type==='string'?widths[t.type]:undefined;
   const dims=t.dims;
   let n=1;
   if(!Array.isArray(dims))n=NaN;
   else for(const dim of dims){if(!Number.isSafeInteger(dim)||dim<0){n=NaN;break}n*=dim}
   const bytes=Math.ceil(n*(width??NaN));
   if(!Number.isSafeInteger(bytes)||bytes<0){unknownTensorCount++;if(g)gpuUnknown=true;else cpuUnknown=true;continue}
   if(g)gpu+=bytes;else{cpu+=bytes;if(bytes===0)cpuEmptyTensorCount++;else cpuNonemptyTensorCount++}
  }catch{unknownTensorCount++;gpuUnknown=true;cpuUnknown=true}
 }
 return {gpuTensorBytes:gpuUnknown||!Number.isSafeInteger(gpu)?null:gpu,cpuTensorBytes:cpuUnknown||!Number.isSafeInteger(cpu)?null:cpu,gpuTensorCount,cpuTensorCount,unknownTensorCount,cpuEmptyTensorCount,cpuNonemptyTensorCount};
}
export class MemoryWindow{
 calls=0;
 gpuTensorBytes:number|null=0;cpuTensorBytes:number|null=0;
 gpuTensorCount=0;cpuTensorCount=0;unknownTensorCount=0;
 cpuEmptyTensorCount=0;cpuNonemptyTensorCount=0;
 encoderCalls=0;encoderGpuBytes:number|null=0;encoderCpuBytes:number|null=0;encoderUnknownCount=0;
 observe(result:unknown){
  try{const m=tensorFootprint(result);this.calls++;
   this.gpuTensorBytes=this.gpuTensorBytes===null||m.gpuTensorBytes===null?null:Math.max(this.gpuTensorBytes,m.gpuTensorBytes);
   this.cpuTensorBytes=this.cpuTensorBytes===null||m.cpuTensorBytes===null?null:Math.max(this.cpuTensorBytes,m.cpuTensorBytes);
   this.gpuTensorCount=Math.max(this.gpuTensorCount,m.gpuTensorCount);this.cpuTensorCount=Math.max(this.cpuTensorCount,m.cpuTensorCount);this.unknownTensorCount=Math.max(this.unknownTensorCount,m.unknownTensorCount);
   this.cpuEmptyTensorCount=Math.max(this.cpuEmptyTensorCount,m.cpuEmptyTensorCount);this.cpuNonemptyTensorCount=Math.max(this.cpuNonemptyTensorCount,m.cpuNonemptyTensorCount);
  }catch{/* no inference impact */}
 }
 observeEncoder(tensor:unknown){
  this.encoderCalls++;
  try{
   const m=tensorFootprint({encoder_outputs:tensor},true);
   const found=m.gpuTensorCount+m.cpuTensorCount+m.unknownTensorCount;
   this.encoderUnknownCount+=!found||m.unknownTensorCount>0?1:0;
   this.encoderGpuBytes=this.encoderGpuBytes===null||!found||m.unknownTensorCount>0||m.gpuTensorBytes===null?null:Math.max(this.encoderGpuBytes,m.gpuTensorBytes);
   this.encoderCpuBytes=this.encoderCpuBytes===null||!found||m.unknownTensorCount>0||m.cpuTensorBytes===null?null:Math.max(this.encoderCpuBytes,m.cpuTensorBytes);
  }catch{this.encoderUnknownCount++;this.encoderGpuBytes=null;this.encoderCpuBytes=null}
 }
 report():MemoryFields{return {calls:this.calls,gpuTensorBytes:this.calls?this.gpuTensorBytes:null,cpuTensorBytes:this.calls?this.cpuTensorBytes:null,gpuTensorCount:this.gpuTensorCount,cpuTensorCount:this.cpuTensorCount,unknownTensorCount:this.unknownTensorCount,cpuEmptyTensorCount:this.cpuEmptyTensorCount,cpuNonemptyTensorCount:this.cpuNonemptyTensorCount,encoderCalls:this.encoderCalls,encoderGpuBytes:this.encoderCalls?this.encoderGpuBytes:null,encoderCpuBytes:this.encoderCalls?this.encoderCpuBytes:null,encoderUnknownCount:this.encoderUnknownCount}}
}
