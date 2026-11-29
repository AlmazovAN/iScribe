import {Tensor} from '@huggingface/transformers';
type TensorRecord=Record<string,unknown>;
type Runner=(audio:Float32Array)=>Promise<Float32Array>;
type BatchRunner=Runner&{batch?:(audio:Float32Array[])=>Promise<Float32Array[]>};
type Processor=(audio:Float32Array)=>Promise<unknown>;
type Model=(inputs:Record<string,Tensor>)=>Promise<unknown>;
export type SpeakerBatchStats={attempts:number;accepted:number;fallbacks:number;calibrations:number;singleCalls:number;batchMs:number;singleMs:number;fallbackReason:number};
export const newSpeakerBatchStats=():SpeakerBatchStats=>({attempts:0,accepted:0,fallbacks:0,calibrations:0,singleCalls:0,batchMs:0,singleMs:0,fallbackReason:0});
function record(value:unknown):TensorRecord|null{return value!==null&&typeof value==='object'?value as TensorRecord:null}
export function releaseSpeakerTensors(...values:unknown[]){
 const seen=new Set<object>();
 for(const value of values){
  const entries=record(value);if(!entries)continue;
  for(const item of Object.values(entries)){
   if(!item||typeof item!=='object'||seen.has(item))continue;
   seen.add(item);
   // Only dispose materialized CPU tensors after all required values are copied.
   try{if(item instanceof Tensor&&(item.location==='cpu'||item.location==='cpu-pinned'))item.dispose()}catch{/* worker retirement is the final boundary */}
  }
 }
}
function same(a:Float32Array,b:Float32Array){return a.length===b.length&&a.every((n,i)=>Number.isFinite(n)&&n===b[i])}
function finiteVector(row:unknown):Float32Array{
 if(!Array.isArray(row)||!row.length||row.some(n=>typeof n!=='number'||!Number.isFinite(n)))throw Error('Unsupported speaker batch output');
 return Float32Array.from(row);
}
export function attachEmbeddingBatch(runner:BatchRunner,processor:Processor,model:Model,stats:SpeakerBatchStats){
 let verified=false,disabled=false,signature:string|null=null;
 const singles=async(audio:Float32Array[])=>{
  const result:Float32Array[]=[];
  for(const pcm of audio){const at=performance.now();try{result.push(await runner(pcm))}finally{stats.singleCalls++;stats.singleMs+=performance.now()-at}}
  return result;
 };
 runner.batch=async audio=>{
  if(disabled||audio.length!==2||audio[0].length!==audio[1].length)return singles(audio);
  const started=performance.now();stats.attempts++;
  const inputs:unknown[]=[],joined:Record<string,Tensor>={};let output:unknown;
  let batch:Float32Array[]|null=null;let currentSignature:string|null=null;let failureReason=1;
  try{
   for(const pcm of audio)inputs.push(await processor(pcm));
   const a=record(inputs[0]),b=record(inputs[1]);
   if(!a||!b)throw Error('Unsupported speaker processor');
   const keys=Object.keys(a).sort();
   if(!keys.length||keys.join(',')!==Object.keys(b).sort().join(','))throw Error('Unsupported speaker inputs');
   const shapes:string[]=[];
   for(const key of keys){
    const x=a[key],y=b[key];
    if(!(x instanceof Tensor)||!(y instanceof Tensor)||x.location!=='cpu'||y.location!=='cpu'||x.type!=='float32'||y.type!=='float32'||
     x.dims[0]!==1||y.dims[0]!==1||x.dims.join(',')!==y.dims.join(','))throw Error('Unsupported batch input shape');
    const xd=x.data,yd=y.data;
    if(!(xd instanceof Float32Array)||!(yd instanceof Float32Array)||xd.length!==yd.length||xd.byteLength+yd.byteLength>8*1024*1024)throw Error('Unsupported batch input size');
    const merged=new Float32Array(xd.length+yd.length);merged.set(xd);merged.set(yd,xd.length);
    joined[key]=new Tensor('float32',merged,[2,...x.dims.slice(1)]);
    shapes.push(key+':'+x.dims.join(','));
   }
   currentSignature=shapes.join(';');
   if(verified&&currentSignature!==signature)throw Error('Batch input signature changed');
   failureReason=2;
   output=await model(joined);
   const fields=record(output);const tensor=fields&&(fields.embeddings??fields.logits??Object.values(fields)[0]);
   if(!(tensor instanceof Tensor)||tensor.location!=='cpu'||tensor.dims.length!==2||tensor.dims[0]!==2)throw Error('Unsupported batch output shape');
   const rows=tensor.tolist();
   if(!Array.isArray(rows)||rows.length!==2)throw Error('Unsupported batch output');
   batch=rows.map(finiteVector);
  }catch{disabled=true;stats.fallbacks++;stats.fallbackReason=failureReason}
  finally{releaseSpeakerTensors(...inputs,joined,output);stats.batchMs+=performance.now()-started}
  if(!batch)return singles(audio);
  if(!verified){
   stats.calibrations++;
   const reference=await singles(audio);
   if(!batch.every((v,i)=>same(v,reference[i]))){disabled=true;stats.fallbacks++;stats.fallbackReason=3;return reference}
   verified=true;signature=currentSignature;
   // Return original single results for calibration pair.
   stats.accepted++;return reference;
  }
  stats.accepted++;return batch;
 };
}
