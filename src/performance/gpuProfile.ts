import {emptyEngineMetrics,type EngineMetrics} from './engineTuning';
import {readDecoderTrace,boundDecoderTrace,DECODER_JOB_LIMIT,DECODER_WINDOW_LIMIT} from './decoderTrace';
import {computeMetricKeys} from './computePolicy';
// Counts actual ORT callback observations, not GPU utilization or operator placement.
export type GpuKernelSample={events:number;timedEvents:number;rawDurationSum:number;rawDurationMax:number;engine?:EngineMetrics};
export const emptyGpuKernelSample=():GpuKernelSample=>({events:0,timedEvents:0,rawDurationSum:0,rawDurationMax:0});
export function observeGpuKernel(sample:GpuKernelSample,data:unknown):void{
 if(!data||typeof data!=='object')return;
 sample.events++;
 const d=data as {startTime?:unknown;endTime?:unknown};
 if(typeof d.startTime!=='number'||typeof d.endTime!=='number'||!Number.isFinite(d.startTime)||!Number.isFinite(d.endTime)||d.endTime<d.startTime)return;
 const duration=d.endTime-d.startTime;
 if(!Number.isFinite(duration)||!Number.isFinite(sample.rawDurationSum+duration))return;
 sample.timedEvents++;sample.rawDurationSum+=duration;sample.rawDurationMax=Math.max(sample.rawDurationMax,duration);
}
export function readGpuKernelSample(value:unknown):GpuKernelSample|null{
 if(!value||typeof value!=='object')return null;
 const v=value as Partial<GpuKernelSample>;
 const {events,timedEvents,rawDurationSum,rawDurationMax}=v;
 if(typeof events!=='number'||!Number.isSafeInteger(events)||events<0||
 typeof timedEvents!=='number'||!Number.isSafeInteger(timedEvents)||timedEvents<0||timedEvents>events||
 typeof rawDurationSum!=='number'||!Number.isFinite(rawDurationSum)||rawDurationSum<0||
 typeof rawDurationMax!=='number'||!Number.isFinite(rawDurationMax)||rawDurationMax<0||rawDurationMax>rawDurationSum)return null;
 const engine=readEngineMetrics(v.engine);
 return {events,timedEvents,rawDurationSum,rawDurationMax,...(engine?{engine}:{})};
}
function readEngineMetrics(value:unknown):EngineMetrics|null{
 if(!value||typeof value!=='object')return null;
 const v=value as Partial<EngineMetrics>;
 const {encoderCalls,encoderMs,gpuEncoderOutputs,timestampFastCalls}=v;
 if(typeof encoderCalls!=='number'||!Number.isSafeInteger(encoderCalls)||encoderCalls<0||typeof encoderMs!=='number'||!Number.isFinite(encoderMs)||encoderMs<0||typeof gpuEncoderOutputs!=='number'||!Number.isSafeInteger(gpuEncoderOutputs)||gpuEncoderOutputs<0||gpuEncoderOutputs>encoderCalls||typeof timestampFastCalls!=='number'||!Number.isSafeInteger(timestampFastCalls)||timestampFastCalls<0)return null;
 const extra:Partial<EngineMetrics>={};
 for(const key of ['decoderCalls','decoderMs','cacheGpuTensors','cacheCpuTensors'] as const){const n=v[key];if(typeof n==='number'&&Number.isFinite(n)&&n>=0&&(key==='decoderMs'||Number.isSafeInteger(n)))extra[key]=n}
 for(const key of computeMetricKeys){const n=v[key];if(typeof n==='number'&&Number.isSafeInteger(n)&&n>=0)extra[key]=n}
 const decoderTrace=readDecoderTrace(v.decoderTrace);
 return {encoderCalls,encoderMs,gpuEncoderOutputs,timestampFastCalls,...extra,...(decoderTrace?{decoderTrace}:{})};
}
export type EngineWindowMetrics=EngineMetrics&{window:number;outcome?:'failed';attempt?:number};
export type GpuProfileSummary={requestedWindows:number;reportedWindows:number;events:number;timedEvents:number;rawDurationSum:number;rawDurationMax:number;engine?:EngineMetrics;engineWindows?:EngineWindowMetrics[]};
export function mergeGpuProfile(previous:GpuProfileSummary|undefined,sample:GpuKernelSample|null,window?:number,failureAttempt?:number):GpuProfileSummary{
 const p:GpuProfileSummary=previous??{requestedWindows:0,reportedWindows:0,...emptyGpuKernelSample()};
 const prior=p.engine??emptyEngineMetrics(),next=sample?.engine;
 const existing=p.engineWindows??[];
 const remaining=DECODER_JOB_LIMIT-existing.reduce((sum,w)=>sum+(w.decoderTrace?.calls.length??0),0);
 const engineWindows=next&&typeof window==='number'&&Number.isSafeInteger(window)&&window>0&&existing.length<DECODER_WINDOW_LIMIT?[...existing,{window,...next,...(failureAttempt===undefined?{}:{outcome:'failed' as const,attempt:failureAttempt}),...(next.decoderTrace?{decoderTrace:boundDecoderTrace(next.decoderTrace,remaining)}:{})}]:existing;
 const engine=next&&failureAttempt===undefined?{encoderCalls:prior.encoderCalls+next.encoderCalls,encoderMs:prior.encoderMs+next.encoderMs,gpuEncoderOutputs:prior.gpuEncoderOutputs+next.gpuEncoderOutputs,timestampFastCalls:prior.timestampFastCalls+next.timestampFastCalls,...Object.fromEntries((['decoderCalls','decoderMs','cacheGpuTensors','cacheCpuTensors',...computeMetricKeys] as const).filter(k=>prior[k]!==undefined||next[k]!==undefined).map(k=>[k,(prior[k]??0)+(next[k]??0)]))}:p.engine;
 return {requestedWindows:p.requestedWindows+1,reportedWindows:p.reportedWindows+(sample?1:0),
 events:p.events+(sample?.events??0),timedEvents:p.timedEvents+(sample?.timedEvents??0),
 rawDurationSum:p.rawDurationSum+(sample?.rawDurationSum??0),rawDurationMax:Math.max(p.rawDurationMax,sample?.rawDurationMax??0),...(engine?{engine}:{}),...(engineWindows.length?{engineWindows}:{})};
}
export function gpuProfileRequested():boolean{
 return import.meta.env.VITE_GPU_PROFILE==='1'||(typeof location!=='undefined'&&new URLSearchParams(location.hash.slice(1)).get('gpu-profile')==='1');
}
