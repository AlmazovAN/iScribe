import type {Choice,GpuBindingObservation} from './gpuChoice';
import type {PerformanceMode} from './types';

export type AsrComputeLane='webgpu'|'webgpu2'|'wasm'|'wasm2'|'webnn'|'unknown';
type Counts=Record<AsrComputeLane,number>;
type Fallback={reason:string;probe:Choice|null;binding:GpuBindingObservation|null};
export type AsrComputeObservations={
 version:1;requestedMode:PerformanceMode;effectiveMode:PerformanceMode;
 lastGpuProbe?:Choice;lastGpuBinding?:GpuBindingObservation;lastAuxiliaryGpuBinding?:GpuBindingObservation;lastGpuFallback?:Fallback;
 successfulInferences:Counts;failedInferences:Counts;
 gpuFailures:Record<string,number>;peakGpuSessions:number;
 poolRestrictions:Record<string,number>;
 peakActiveCpuWindows?:number;peakActiveGpuWindows?:number;peakConcurrentWindows?:number;fourLaneOverlapObserved?:boolean;
};
type Observation={
 requestedMode:PerformanceMode;effectiveMode:PerformanceMode;
 probe?:Choice|null;binding?:GpuBindingObservation|null;auxiliaryBinding?:GpuBindingObservation|null;fallback?:Fallback|null;
 activeGpuSessions:number;activeWindows?:{cpu:number;gpu:number};lane?:AsrComputeLane;outcome?:'success'|'failure';
 failure?:'gpu-device-lost'|'resource'|'gpu-unavailable'|null;poolRestriction?:string;
};
const emptyCounts=():Counts=>({webgpu:0,webgpu2:0,wasm:0,wasm2:0,webnn:0,unknown:0});
export function asrComputeLane(value:string):AsrComputeLane{
 return value==='webgpu'||value==='webgpu2'||value==='wasm'||value==='wasm2'||value==='webnn'?value:'unknown';
}
export function observeAsrCompute(previous:AsrComputeObservations|undefined,o:Observation):AsrComputeObservations{
 const successfulInferences={...emptyCounts(),...previous?.successfulInferences};
 const failedInferences={...emptyCounts(),...previous?.failedInferences};
 const gpuFailures={...previous?.gpuFailures},poolRestrictions={...previous?.poolRestrictions};
 if(o.lane&&o.outcome)(o.outcome==='success'?successfulInferences:failedInferences)[o.lane]++;
 if(o.failure)gpuFailures[o.failure]=(gpuFailures[o.failure]??0)+1;
 if(o.poolRestriction)poolRestrictions[o.poolRestriction]=(poolRestrictions[o.poolRestriction]??0)+1;
 return {version:1,requestedMode:o.requestedMode,effectiveMode:o.effectiveMode,
  lastGpuProbe:o.probe&&o.probe.reason!=='cpu'?o.probe:previous?.lastGpuProbe,
  lastGpuBinding:o.binding??previous?.lastGpuBinding,lastAuxiliaryGpuBinding:o.auxiliaryBinding??previous?.lastAuxiliaryGpuBinding,lastGpuFallback:o.fallback??previous?.lastGpuFallback,
  successfulInferences,failedInferences,gpuFailures,poolRestrictions,
  peakGpuSessions:Math.max(previous?.peakGpuSessions??0,o.activeGpuSessions),
  peakActiveCpuWindows:o.activeWindows?Math.max(previous?.peakActiveCpuWindows??0,o.activeWindows.cpu):previous?.peakActiveCpuWindows,
  peakActiveGpuWindows:o.activeWindows?Math.max(previous?.peakActiveGpuWindows??0,o.activeWindows.gpu):previous?.peakActiveGpuWindows,
  peakConcurrentWindows:o.activeWindows?Math.max(previous?.peakConcurrentWindows??0,o.activeWindows.cpu+o.activeWindows.gpu):previous?.peakConcurrentWindows,
  fourLaneOverlapObserved:o.activeWindows?Boolean(previous?.fourLaneOverlapObserved||o.activeWindows.cpu===2&&o.activeWindows.gpu===2):previous?.fourLaneOverlapObserved};
}
export function asrComputeReport(value:AsrComputeObservations|undefined){
 if(!value)return null;
 return {...value,requestedGpuPreference:value.lastGpuBinding?.preference??(value.lastGpuProbe?value.lastGpuProbe.high?'high-performance':'low-power':null),
  physicalGpuIdentity:'unconfirmed',parallelGpuRestriction:'two-logical-sessions-physical-identity-unconfirmed',
  limitation:'Counts are observed inference outcomes (not unique committed windows). WASM lanes are dedicated CPU workers; WebGPU can contain CPU operators. GPU sessions count logical ASR workers, not individual ONNX graphs. Adapter properties are browser-reported, not physical identifiers. Active-window peaks count logical overlapping dispatches, not physical execution or utilization.'};
}
