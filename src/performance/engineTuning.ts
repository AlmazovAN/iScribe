// Transformers.js 4.3.1 Whisper timestamp processor, with equivalent
// Float32 rounding at the same two points as log_softmax().map(Math.exp).
// No sampling, timestamp rules or model weights are changed.
export function timestampMassWins(logits:Float32Array,begin:number):boolean{
 let textMax=logits[0],hasTimestamp=false;
 for(let i=1;i<begin;i++)if(logits[i]>textMax)textMax=logits[i];
 let maximum=textMax;
 for(let i=begin;i<logits.length;i++){
  const value=logits[i];
  if(value!==-Infinity)hasTimestamp=true;
  if(value>maximum)maximum=value;
 }
 if(!hasTimestamp||!Number.isFinite(maximum))return false;
 let sum=0;
 for(let i=0;i<logits.length;i++)sum+=Math.exp(logits[i]-maximum);
 const logSum=Math.log(sum);
 let timestampSum=0;
 for(let i=begin;i<logits.length;i++)timestampSum+=Math.fround(Math.exp(Math.fround(logits[i]-maximum-logSum)));
 return Math.log(timestampSum)>Math.fround(textMax-maximum-logSum);
}
export type TimestampRules={no_timestamps_token_id:number;timestamp_begin:number;begin_index:number;eos_token_id:number};
export function fastWhisperTimestamp(logits:Float32Array,ids:readonly (bigint|number)[],rules:TimestampRules):boolean{
 const {no_timestamps_token_id:without,timestamp_begin:begin,begin_index:start,eos_token_id:eos}=rules;
 if(!Number.isInteger(begin)||begin<1||begin>=logits.length||without!==begin-1||
  !Number.isInteger(start)||start<0||start>ids.length||!Number.isInteger(eos)||eos<0||eos>begin)return false;
 logits[without]=-Infinity;
 if(ids.length===start){logits.fill(-Infinity,0,begin);return true}
 const last=ids.length>start&&ids[ids.length-1]>=begin;
 const penultimate=ids.length-start<2||ids[ids.length-2]>=begin;
 if(last){
  if(penultimate)logits.fill(-Infinity,begin);
  else logits.fill(-Infinity,0,eos);
 }
 if(timestampMassWins(logits,begin))logits.fill(-Infinity,0,begin);
 return true;
}
export type EngineMetrics={encoderCalls:number;encoderMs:number;gpuEncoderOutputs:number;timestampFastCalls:number;decoderCalls?:number;decoderMs?:number;cacheGpuTensors?:number;cacheCpuTensors?:number};
export const emptyEngineMetrics=():EngineMetrics=>({encoderCalls:0,encoderMs:0,gpuEncoderOutputs:0,timestampFastCalls:0});
type TensorLike={location?:string;dispose?:()=>void};
type WhisperModel=object;
type TimestampCall=(this:TimestampRules,ids:readonly (readonly (number|bigint)[])[],logits:unknown)=>unknown;
type ModelCall=(this:WhisperModel,...args:unknown[])=>Promise<unknown>;
// Observe real forward results without reading tensor contents or downloading GPU buffers.
export function observeDecoderResult(m:EngineMetrics,result:unknown,elapsed:number){
 m.decoderCalls=(m.decoderCalls??0)+1;m.decoderMs=(m.decoderMs??0)+elapsed;
 if(!result||typeof result!=='object')return;
 for(const [key,value] of Object.entries(result)){
  if(!key.startsWith('present')||!value||typeof value!=='object')continue;
  const location=(value as TensorLike).location;
  if(location==='gpu-buffer')m.cacheGpuTensors=(m.cacheGpuTensors??0)+1;
  else if(location==='cpu'||location==='cpu-pinned')m.cacheCpuTensors=(m.cacheCpuTensors??0)+1;
 }
}
// The real exported Whisper classes are patched once, inside the ASR Worker.
// Only our own GPU encoder outputs are disposed, after a completed generation
// or immediately before its next sequential encoder pass.
export function installWhisperTuning(timestampClass:unknown,modelClass:unknown,metrics:()=>EngineMetrics|null,fastEnabled:()=>boolean,gpuOutputEnabled:()=>boolean=()=>false){
 const timestamp=(timestampClass as {prototype:{_call:TimestampCall}}).prototype;
 const original=timestamp._call;
 const model=(modelClass as {prototype:{generate:ModelCall;_prepare_encoder_decoder_kwargs_for_generation:ModelCall;forward?:ModelCall}}).prototype;
 const prepare=model._prepare_encoder_decoder_kwargs_for_generation,generate=model.generate;
 if(typeof original!=='function'||typeof prepare!=='function'||typeof generate!=='function')throw new Error('Unsupported Whisper tuning hooks');
 timestamp._call=function(ids,logits){
  if(fastEnabled()&&ids.length===1){
   const data=(logits as {[index:number]:{data?:unknown}})[0]?.data;
   if(data instanceof Float32Array&&fastWhisperTimestamp(data,ids[0],this)){
    const m=metrics();if(m)m.timestampFastCalls++;
    return logits;
   }
  }
  return original.call(this,ids,logits);
 };
 const forward=model.forward;
 if(typeof forward==='function')model.forward=async function(...args){
  const m=metrics();if(!m)return forward.apply(this,args);
  const started=performance.now();const result=await forward.apply(this,args);
  observeDecoderResult(m,result,performance.now()-started);return result;
 };
 const owned=new WeakMap<object,TensorLike>();
 const release=(self:object)=>{
  const tensor=owned.get(self);owned.delete(self);
  if(tensor?.location==='gpu-buffer')try{tensor.dispose?.()}catch{/* Worker retirement remains the final resource boundary. */}
 };
 model._prepare_encoder_decoder_kwargs_for_generation=async function(...args){
  release(this);
  const started=performance.now();
  const result=await prepare.apply(this,args);
  const m=metrics();if(m){m.encoderCalls++;m.encoderMs+=performance.now()-started}
  const tensor=(result as {encoder_outputs?:TensorLike})?.encoder_outputs;
  if(tensor?.location==='gpu-buffer'){if(gpuOutputEnabled())owned.set(this,tensor);if(m)m.gpuEncoderOutputs++}
  return result;
 };
 model.generate=async function(...args){try{return await generate.apply(this,args)}finally{release(this)}};
}
