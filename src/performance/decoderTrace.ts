// ENGINE-04: bounded wall-clock observations; never read tensor contents or fence GPU.
import {stateDuring,type RenderObservation} from './renderIsolation';
export const DECODER_TRACE_LIMIT=512;
export const DECODER_JOB_LIMIT=12000;
export const DECODER_WINDOW_LIMIT=512;
export type DecoderCall=[offsetMs:number,forwardMs:number,sessionCalls:number,sessionMs:number|null,gapMs:number|null,gpuCacheOutputs:number,cpuCacheOutputs:number];
export type KvPlacement=[gpu:number,cpu:number,other:number,empty:number];
const seekReasons=['start','fallback-start','advance','empty','invalid-step','short-steps','fallback','invalid-recovery'] as const;
export type WhisperSeekPass=[startFrame:number,endFrame:number,nextFrame:number,reason:typeof seekReasons[number]];
export type DecoderTrace={seekPasses?:WhisperSeekPass[];seekPassesDropped?:number;retainedSummary?:ReturnType<typeof summarizeCalls>;firstSessionStartMs?:number;firstSessionElapsedMs?:number;activeSessionStartMs?:number;sampleOffsetMs?:number;kvInputs?:KvPlacement[];kvOutputs?:KvPlacement[];timeOriginMs:number;startedMs:number;calls:DecoderCall[];dropped:number;sessionHookAvailable:boolean;workerLagMaxMs:number|null;workerLagSamples:number;timestampMs:number;timestampCalls:number;host?:{generation:number;visibilityStart:string;visibilityEnd:string;visibilityChanges:{atMs:number;state:string}[];visibilityDropped:number;renderStart?:RenderObservation;renderEnd?:RenderObservation;renderChanges?:{atMs:number;state:RenderObservation}[];renderDropped?:number}};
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
 const placement=(v:unknown):KvPlacement[]|undefined=>Array.isArray(v)&&v.length===2&&v.every(row=>Array.isArray(row)&&row.length===4&&row.every(integer))?v:undefined;
 const seekPasses=Array.isArray(t.seekPasses)&&t.seekPasses.length<=128&&t.seekPasses.every(p=>
  Array.isArray(p)&&p.length===4&&p.slice(0,3).every(integer)&&p[0]<p[1]&&seekReasons.includes(p[3]))?t.seekPasses:undefined;
 const kvInputs=placement(t.kvInputs),kvOutputs=placement(t.kvOutputs);
 return {...(seekPasses?{seekPasses,seekPassesDropped:integer(t.seekPassesDropped)?t.seekPassesDropped:0}:{}),...(nonnegative(t.firstSessionStartMs)?{firstSessionStartMs:t.firstSessionStartMs}:{}),...(nonnegative(t.firstSessionElapsedMs)?{firstSessionElapsedMs:t.firstSessionElapsedMs}:{}),...(nonnegative(t.activeSessionStartMs)?{activeSessionStartMs:t.activeSessionStartMs}:{}),...(nonnegative(t.sampleOffsetMs)?{sampleOffsetMs:t.sampleOffsetMs}:{}),...(kvInputs?{kvInputs}:{}),...(kvOutputs?{kvOutputs}:{}),timeOriginMs:t.timeOriginMs,startedMs:t.startedMs,calls,dropped:t.dropped,sessionHookAvailable:t.sessionHookAvailable,workerLagMaxMs:t.workerLagMaxMs,workerLagSamples:t.workerLagSamples,timestampMs:t.timestampMs,timestampCalls:t.timestampCalls};
}
export function boundDecoderTrace(trace:DecoderTrace,remaining:number):DecoderTrace{
 const calls=trace.calls.slice(0,Math.max(0,remaining));
 return {...trace,retainedSummary:trace.retainedSummary??summarizeCalls(trace.calls),calls,dropped:trace.dropped+trace.calls.length-calls.length};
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
function summarizeCalls(calls:DecoderCall[]){
 const sorted=calls.map(c=>c[1]).sort((a,b)=>a-b);
 const percentile=(p:number)=>sorted.length?sorted[Math.ceil(p*sorted.length)-1]:null;
 return {observedCalls:sorted.length,p50Ms:percentile(.5),p95Ms:percentile(.95),maxMs:percentile(1),slowCalls:sorted.filter(n=>n>=200).length,criticalCalls:sorted.filter(n=>n>=400).length};
}
export function summarizeDecoderTrace(trace:DecoderTrace){
 const {retainedSummary,...details}=trace;
 const transitions=trace.calls.flatMap((c,i)=>i>0&&((c[1]>=200)!==(trace.calls[i-1][1]>=200))?[i+1]:[]);
 return { ...details,firstForwardMs:trace.calls[0]?.[1]??null,firstSessionMs:trace.firstSessionElapsedMs??trace.calls[0]?.[3]??null,kvRows:['self-attention','cross-attention'],kvColumns:['gpu','cpu','other','empty'],callColumns:['offsetMs','forwardMs','sessionCalls','sessionMs','gapMs','gpuCacheOutputs','cpuCacheOutputs'],...(retainedSummary??summarizeCalls(trace.calls)),transitionCallIndices:transitions,thresholdMs:200,renderStateSummary:summarizeRenderStates(trace),scope:'recorded calls only; forward/session are inclusive wall time, not GPU kernel time; gap includes all between-forward work; null is unavailable' };
}
