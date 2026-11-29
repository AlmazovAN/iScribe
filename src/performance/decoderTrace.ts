// ENGINE-04: bounded wall-clock observations; never read tensor contents or fence GPU.
import {stateDuring,type RenderObservation} from './renderIsolation';
export const DECODER_TRACE_LIMIT=512;
export const DECODER_JOB_LIMIT=12000;
export type DecoderCall=[offsetMs:number,forwardMs:number,sessionCalls:number,sessionMs:number|null,gapMs:number|null,gpuCacheOutputs:number,cpuCacheOutputs:number];
export type DecoderTrace={timeOriginMs:number;startedMs:number;calls:DecoderCall[];dropped:number;sessionHookAvailable:boolean;workerLagMaxMs:number|null;workerLagSamples:number;timestampMs:number;timestampCalls:number;host?:{generation:number;visibilityStart:string;visibilityEnd:string;visibilityChanges:{atMs:number;state:string}[];visibilityDropped:number;renderStart?:RenderObservation;renderEnd?:RenderObservation;renderChanges?:{atMs:number;state:RenderObservation}[];renderDropped?:number}};
export function newDecoderTrace(now=performance.now(),origin=performance.timeOrigin):DecoderTrace{
 return {timeOriginMs:origin,startedMs:now,calls:[],dropped:0,sessionHookAvailable:false,workerLagMaxMs:null,workerLagSamples:0,timestampMs:0,timestampCalls:0};
}
const round=(n:number)=>Math.round(n*100)/100;
export function recordDecoderCall(trace:DecoderTrace,started:number,elapsed:number,sessionCalls:number,sessionMs:number,gap:number|null,gpu:number,cpu:number){
 if(trace.calls.length>=DECODER_TRACE_LIMIT){trace.dropped++;return}
 trace.calls.push([round(Math.max(0,started-trace.startedMs)),round(elapsed),sessionCalls,sessionCalls?round(sessionMs):null,gap===null?null:round(Math.max(0,gap)),gpu,cpu]);
}
const nonnegative=(n:unknown):n is number=>typeof n==='number'&&Number.isFinite(n)&&n>=0;
const integer=(n:unknown):n is number=>nonnegative(n)&&Number.isSafeInteger(n);
export function readDecoderTrace(value:unknown):DecoderTrace|undefined{
 if(!value||typeof value!=='object')return;
 const t=value as Partial<DecoderTrace>;
 if(!nonnegative(t.timeOriginMs)||!nonnegative(t.startedMs)||!integer(t.dropped)||typeof t.sessionHookAvailable!=='boolean'||!integer(t.workerLagSamples)||!(t.workerLagMaxMs===null||nonnegative(t.workerLagMaxMs))||!nonnegative(t.timestampMs)||!integer(t.timestampCalls)||!Array.isArray(t.calls)||t.calls.length>DECODER_TRACE_LIMIT)return;
 const calls:DecoderCall[]=[];
 for(const raw of t.calls){
  if(!Array.isArray(raw)||raw.length!==7) return;
  const [offset,elapsed,count,session,gap,gpu,cpu]=raw;
  if(!nonnegative(offset)||!nonnegative(elapsed)||!integer(count)||!(session===null||nonnegative(session))||(count===0)!==(session===null)||!(gap===null||nonnegative(gap))||!integer(gpu)||!integer(cpu))return;
  calls.push([offset,elapsed,count,session,gap,gpu,cpu]);
 }
 return {timeOriginMs:t.timeOriginMs,startedMs:t.startedMs,calls,dropped:t.dropped,sessionHookAvailable:t.sessionHookAvailable,workerLagMaxMs:t.workerLagMaxMs,workerLagSamples:t.workerLagSamples,timestampMs:t.timestampMs,timestampCalls:t.timestampCalls};
}
export function boundDecoderTrace(trace:DecoderTrace,remaining:number):DecoderTrace{
 const calls=trace.calls.slice(0,Math.max(0,remaining));
 return {...trace,calls,dropped:trace.dropped+trace.calls.length-calls.length};
}
// Group calls by stable state. Calls straddling a recorded transition are
// reported separately; missing/truncated host observations stay unknown.
export function summarizeRenderStates(trace:DecoderTrace){
 const h=trace.host;
 if(!h)return null;
 const groups:Record<string,{count:number;totalMs:number;fastCalls:number;slowCalls:number}>={};
 for(const c of trace.calls){
  const start=trace.timeOriginMs+trace.startedMs+c[0],end=start+c[1];
  const visible=h.visibilityDropped?'unavailable':stateDuring(h.visibilityStart,h.visibilityChanges,start,end);
  const render=h.renderDropped?'unavailable':stateDuring(h.renderStart??'unavailable',h.renderChanges??[],start,end);
  const key=visible+'/'+render;
  const group=groups[key]??(groups[key]={count:0,totalMs:0,fastCalls:0,slowCalls:0});
  group.count++;group.totalMs+=c[1];if(c[1]<100)group.fastCalls++;if(c[1]>=200)group.slowCalls++;
 }
 return Object.fromEntries(Object.entries(groups).map(([key,g])=>[key,{...g,totalMs:round(g.totalMs),meanMs:round(g.totalMs/g.count)}]));
}
export function summarizeDecoderTrace(trace:DecoderTrace){
 const sorted=trace.calls.map(c=>c[1]).sort((a,b)=>a-b);
 const percentile=(p:number)=>sorted.length?sorted[Math.ceil(p*sorted.length)-1]:null;
 const transitions=trace.calls.flatMap((c,i)=>i>0&&((c[1]>=200)!==(trace.calls[i-1][1]>=200))?[i+1]:[]);
 return { ...trace,callColumns:['offsetMs','forwardMs','sessionCalls','sessionMs','gapMs','gpuCacheOutputs','cpuCacheOutputs'],p50Ms:percentile(.5),p95Ms:percentile(.95),maxMs:percentile(1),slowCalls:sorted.filter(n=>n>=200).length,criticalCalls:sorted.filter(n=>n>=400).length,transitionCallIndices:transitions,thresholdMs:200,renderStateSummary:summarizeRenderStates(trace),scope:'recorded calls only; forward/session are inclusive wall time, not GPU kernel time; gap includes all between-forward work; null is unavailable' };
}
