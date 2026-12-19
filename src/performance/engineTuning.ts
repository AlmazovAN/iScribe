import {supportsWhisperOptimizations} from './computePolicy';
// Transformers.js 4.3.1 Whisper timestamp processor, with equivalent
// Float32 rounding at the same two points as log_softmax().map(Math.exp).
// No sampling, timestamp rules or model weights are changed.
// The fast timestamp processor has an existing reference-equivalence suite.
 // Default only for Base or Small on WebGPU/Max, and keep an explicit A/B switch.
export function timestampFastRequested(hash:string,model:string|null,backend:string|null,mode:string|undefined,auxiliary:boolean):boolean{
 if(auxiliary)return false;
 const flag=new URLSearchParams(hash.replace(/^#/,'')).get('timestamp-fast');
 if(flag==='0')return false;
 if(flag==='1')return true;
 return supportsWhisperOptimizations(model)&&backend==='webgpu'&&mode==='max';
}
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
 // Masked logits contribute exact +0; omit these unnecessary exp calls.
 for(let i=0;i<logits.length;i++)if(logits[i]!==-Infinity)sum+=Math.exp(logits[i]-maximum);
 const logSum=Math.log(sum);
 let timestampSum=0;
 for(let i=begin;i<logits.length;i++)if(logits[i]!==-Infinity)timestampSum+=Math.fround(Math.exp(Math.fround(logits[i]-maximum-logSum)));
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
import {recordDecoderCall,type DecoderTrace,type KvPlacement} from './decoderTrace';
import type {ComputeMetrics} from './computePolicy';
export type EngineMetrics=ComputeMetrics&{decoderTrace?:DecoderTrace;encoderCalls:number;encoderMs:number;gpuEncoderOutputs:number;timestampFastCalls:number;decoderCalls?:number;decoderMs?:number;cacheGpuTensors?:number;cacheCpuTensors?:number};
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
export function installWhisperTuning(timestampClass:unknown,modelClass:unknown,metrics:()=>EngineMetrics|null,fastEnabled:()=>boolean,gpuOutputEnabled:()=>boolean=()=>false,observeMemory?:(result:unknown)=>void,observeEncoderMemory?:(tensor:unknown)=>void,onDecoderProgress?:()=>void){
 const timestamp=(timestampClass as {prototype:{_call:TimestampCall}}).prototype;
 const original=timestamp._call;
 const model=(modelClass as {prototype:{generate:ModelCall;_prepare_encoder_decoder_kwargs_for_generation:ModelCall;forward?:ModelCall}}).prototype;
 const prepare=model._prepare_encoder_decoder_kwargs_for_generation,generate=model.generate;
 if(typeof original!=='function'||typeof prepare!=='function'||typeof generate!=='function')throw new Error('Unsupported Whisper tuning hooks');
 timestamp._call=function(ids,logits){
  const trace=metrics()?.decoderTrace,started=trace?performance.now():0;
  try{
  if(fastEnabled()&&ids.length===1){
   const data=(logits as {[index:number]:{data?:unknown}})[0]?.data;
   if(data instanceof Float32Array&&fastWhisperTimestamp(data,ids[0],this)){
    const m=metrics();if(m)m.timestampFastCalls++;
    return logits;
   }
  }
  return original.call(this,ids,logits);
  }finally{if(trace){trace.timestampCalls++;trace.timestampMs+=performance.now()-started}}
 };
 // Optional, instance-local ONNX session hook. Unsupported session layout is
 // reported as unavailable. Do not touch feeds, outputs, provider or GPU queues.
 type SessionRun=(this:object,...args:unknown[])=>unknown;
 type Session={run?:SessionRun};
 type RunObservation={calls:number;ms:number;trace:DecoderTrace};
 const observePlacement=(tensors:unknown,prefix:string,rows:KvPlacement[])=>{
  if(!tensors||typeof tensors!=='object')return;
  for(const [name,value] of Object.entries(tensors)){
   if(!name.startsWith(prefix)||!value||typeof value!=='object')continue;
   const tensor=value as {dims?:number[];location?:string};
   const row=rows[name.includes('.encoder.')?1:0];
   const index=tensor.dims?.includes(0)?3:tensor.location==='gpu-buffer'?0:tensor.location==='cpu'||tensor.location==='cpu-pinned'?1:2;
   row[index]++;
  }
 };
 const sessionObservers=new WeakMap<object,{current:RunObservation|null}>();
 const lastEnd=new WeakMap<DecoderTrace,number>();
 const attachSessions=(self:object,trace:DecoderTrace,observation:RunObservation)=>{
  const attached:{current:RunObservation|null}[]=[];
  try{
   const sessions=(self as {sessions?:Record<string,unknown>}).sessions;
   for(const [name,value] of Object.entries(sessions??{})){
    if(!name.includes('decoder')||!value||typeof value!=='object')continue;
    const session=value as Session;
    if(typeof session.run!=='function')continue;
    let observer=sessionObservers.get(session);
    if(!observer){
     const originalRun=session.run;
     const state:{current:RunObservation|null}={current:null};
     const wrapped:SessionRun=async function(...args){
      const current=state.current;
      if(!current)return originalRun.apply(this,args);
      const started=performance.now();
      const trace=current.trace;
      const first=trace.firstSessionStartMs===undefined;
      trace.activeSessionStartMs=Math.max(0,started-trace.startedMs);
      if(first)trace.firstSessionStartMs=trace.activeSessionStartMs;
      observePlacement(args[0],'past_key_values.',trace.kvInputs??=[[0,0,0,0],[0,0,0,0]]);
      if(first)onDecoderProgress?.();
      try{
       const outputs=await originalRun.apply(this,args);
       observePlacement(outputs,'present.',trace.kvOutputs??=[[0,0,0,0],[0,0,0,0]]);
       return outputs;
      }
      finally{
       const elapsed=performance.now()-started;
       current.calls++;current.ms+=elapsed;
       if(first)trace.firstSessionElapsedMs=elapsed;
       delete trace.activeSessionStartMs;
      }
     };
     try{session.run=wrapped}catch{continue}
     if(session.run!==wrapped)continue;
     observer=state;sessionObservers.set(session,state);
    }
    observer.current=observation;attached.push(observer);trace.sessionHookAvailable=true;
   }
  }catch{/* Unknown session layout: leave normal forward available. */}
  return attached;
 };
 const forward=model.forward;
 if(typeof forward==='function')model.forward=async function(...args){
  const m=metrics();if(!m)return forward.apply(this,args);
  const trace=m.decoderTrace,observation=trace?{calls:0,ms:0,trace}:undefined;
  const attached=observation?attachSessions(this,observation.trace,observation):[];
  const started=performance.now(),previous=trace?lastEnd.get(trace):undefined;
  const gpuBefore=m.cacheGpuTensors??0,cpuBefore=m.cacheCpuTensors??0;
  try{
   const result=await forward.apply(this,args),ended=performance.now();
   observeDecoderResult(m,result,ended-started);
   if(observeMemory)try{observeMemory(result)}catch{/* optional memory observation */}
   if(trace&&observation){
    recordDecoderCall(trace,started,ended-started,observation.calls,observation.ms,previous===undefined?null:started-previous,(m.cacheGpuTensors??0)-gpuBefore,(m.cacheCpuTensors??0)-cpuBefore);
    lastEnd.set(trace,ended);
    onDecoderProgress?.();
   }
   return result;
  }finally{for(const observer of attached)observer.current=null}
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
  if(observeEncoderMemory)try{observeEncoderMemory(tensor)}catch{/* optional memory observation */}
  if(tensor?.location==='gpu-buffer'){if(gpuOutputEnabled())owned.set(this,tensor);if(m)m.gpuEncoderOutputs++}
  return result;
 };
 model.generate=async function(...args){const m=metrics();if(m)m.generateCalls=(m.generateCalls??0)+1;try{return await generate.apply(this,args)}finally{release(this)}};
}
