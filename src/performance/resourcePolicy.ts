import {profiles} from './profiles';
import {getModelCapabilities} from './modelCapabilities';
import type {DeviceHints} from './profiler';
import type {PerformanceMode,ResourcePolicy,ResourceObservations} from './types';
// Both buttons share the existing fast pipeline. The former medium profile
// remains the first recovery step, never promoted back to max within a run.
// Device intent is independent of CPU throughput and recovery pacing.
export function gpuIntent(mode:PerformanceMode):'integrated-preferred'|'discrete-eligible'{
 return mode==='max'?'discrete-eligible':'integrated-preferred';
}
// Recovery caps apply to GPU selection as well as CPU/prefetch resources.
export function allowsHighPerformanceGpu(policy:ResourcePolicy|null):boolean{
 return policy!==null&&gpuIntent(policy.requested)==='discrete-eligible'&&policy.effective==='max';
}
export function executionProfile(mode:PerformanceMode):PerformanceMode{
 return mode==='medium'?'max':mode;
}
export function resolveResourcePolicy(requested:PerformanceMode,hints:DeviceHints,recoveryCap:PerformanceMode='max'):ResourcePolicy&{targetPrefetchWindows:0|1|2}{
 const profile=executionProfile(requested);
 const effective=profile==='max'?recoveryCap:profile;
 const config=profiles[effective];
 const reasons:ResourcePolicy['reasons']=[];
 if(effective!==profile)reasons.push('recovery-cap');
 const cores=Number.isFinite(hints.logicalProcessors)&&hints.logicalProcessors!>0?Math.floor(hints.logicalProcessors!):1;
 let targetWasmThreads=1;
 if(hints.configuredWasmThreads===1||hints.wasmThreadPrerequisites!==true)reasons.push('thread-prerequisites');
 else{
  if(cores<=1)reasons.push('cpu-hint');
  targetWasmThreads=effective==='eco'?1:Math.max(1,Math.min(8,cores-1,effective==='medium'?Math.floor(cores/2):cores-1));
 }
 let targetPrefetchWindows:0|1|2=config.prefetch;
 const memory=hints.deviceMemoryGiB;
 // Chromium deviceMemory commonly tops out at 8 GiB. Keep the
 // conservative fallback depth. WebGPU can use a bounded 2–4 window queue.
 const cap=memory===null||!Number.isFinite(memory)||memory<=4?0:memory<16?1:2;
 if(targetPrefetchWindows>cap){targetPrefetchWindows=cap;reasons.push('memory-hint')}
 return {requested,effective,targetWasmThreads,targetPrefetchWindows,pauseRatio:config.pauseRatio,maxPauseMs:config.maxPauseMs,reasons};
}
export function boundaryPauseMs(policy:ResourcePolicy,previousInferenceMs:number):number{
 if(!Number.isFinite(previousInferenceMs)||previousInferenceMs<=0)return 0;
 return Math.min(policy.maxPauseMs,Math.max(0,Math.round(previousInferenceMs*policy.pauseRatio)));
}
export function observeWindowPolicy(previous:ResourceObservations|undefined,policy:ResourcePolicy):ResourceObservations{
 const windowCounts={eco:0,medium:0,max:0,...previous?.windowCounts};
 const requestedWindowCounts={eco:0,medium:0,max:0,...previous?.requestedWindowCounts};
 windowCounts[policy.effective]++;requestedWindowCounts[policy.requested]++;
 return {version:1,windowCounts,requestedWindowCounts,lastPolicy:policy,pauseCount:previous?.pauseCount??0,pauseMs:previous?.pauseMs??0};
}
export function observeResourcePause(previous:ResourceObservations,ms:number):ResourceObservations{
 return Number.isFinite(ms)&&ms>=0?{...previous,pauseCount:previous.pauseCount+1,pauseMs:previous.pauseMs+ms}:previous;
}
export function resourceReport(value:ResourceObservations|undefined,wasmThreadPolicy=false,prefetchPolicy=false){
 if(!value)return null;
 const p=value.lastPolicy;
 return {version:1,windowCounts:{eco:value.windowCounts.eco,medium:value.windowCounts.medium,max:value.windowCounts.max},
 requestedWindowCounts:{eco:value.requestedWindowCounts.eco,medium:value.requestedWindowCounts.medium,max:value.requestedWindowCounts.max},
 lastPolicy:{requested:p.requested,effective:p.effective,gpuIntent:gpuIntent(p.requested),targetWasmThreads:p.targetWasmThreads,targetPrefetchWindows:p.targetPrefetchWindows,
 pauseRatio:p.pauseRatio,maxPauseMs:p.maxPauseMs,reasons:p.reasons,adaptiveBudget:p.adaptiveBudget??null,prefetchAdaptation:p.prefetchAdaptation??null,maxPrefetchTrial:p.maxPrefetchTrial??null},
 pauseCount:value.pauseCount,pauseMs:Math.round(value.pauseMs*100)/100,
 applied:{boundaryPacing:true,wasmThreadPolicy,prefetchPolicy,backendSelectionPolicy:true},
 limitation:'WASM thread policy is confirmed only for observed WASM attempts with a Worker configuration message; prefetch is confirmed when at least one streamed window was scheduled. Counts refer to windows admitted to processing, including interrupted windows. Pause time is observed wall time; not measured CPU/GPU utilization. Adaptive prefetch trials use host readiness and wait observations; no guaranteed speedup. Adaptive budget uses only observed main-thread JS heap ratio or allocation failures, not total RAM, VRAM or free memory.'};
}

 // PERF-05: conservative admission for additional ASR sessions.
 // Memory hints are device capacity estimates, not measured free memory.
 export function whisperAuxiliaryLimit(model:string,policy:ResourcePolicy,hints:DeviceHints,backend:string):number{
  if(policy.adaptiveBudget?.auxiliaryAllowed===false)return 0;
  if(!['whisper-base','whisper-small','whisper-large-v3'].includes(model))return 0;
  if(backend!=='webgpu'&&backend!=='wasm')return 0;
  const memory=hints.deviceMemoryGiB??0;
  const cores=hints.logicalProcessors??0;
  if(!Number.isFinite(memory)||!Number.isFinite(cores)||cores<4)return 0;
  const minimum=model==='whisper-large-v3'?16:model==='whisper-small'?8:4;
  if(memory<minimum)return 0;
  if(policy.effective==='eco')return policy.requested==='eco'&&backend==='webgpu'?1:0;
  if(backend==='wasm')return cores>policy.targetWasmThreads?1:0;
  return memory>=8&&cores>=4&&policy.effective==='max'?2:1;
 }

// CPU lane admission remains model- and capacity-aware. GPU lanes are
// admitted separately by the ResourceManager; no physical GPU identity claim.
export function asrAuxiliaryLimit(model:string,policy:ResourcePolicy,hints:DeviceHints,backend:string):number{
 if(policy.adaptiveBudget?.auxiliaryAllowed===false)return 0;
 const capabilities=getModelCapabilities(model);
 if(!capabilities?.parallelWasm)return 0;
 if(capabilities.family==='whisper')return whisperAuxiliaryLimit(model,policy,hints,backend);
 if(backend!=='webgpu'&&backend!=='wasm')return 0;
 const cores=hints.logicalProcessors??0,memory=hints.deviceMemoryGiB??0;
 if(!Number.isFinite(memory)||!Number.isFinite(cores)||memory<4||cores<2)return 0;
 if(policy.effective==='eco')return policy.requested==='eco'&&backend==='webgpu'?1:0;
 if(backend==='wasm')return 1;
 return memory>=8&&cores>=4?2:1;
}

// PERF-07.1: both fast modes have the same maximum logical 2 CPU + 2 GPU
// lanes. A second GPU session is a bounded trial, not a second physical GPU.
// Preserve the stronger Large v3 guard because duplicate sessions can be
// expensive and the browser's capacity hint is not free RAM/VRAM.
export function asrGpuAuxiliaryLimit(model:string,policy:ResourcePolicy,hints:DeviceHints,backend:string,explicitPrimaryGpu:boolean):0|1{
 if(policy.adaptiveBudget?.auxiliaryAllowed===false||policy.effective!=='max'||policy.requested==='eco'||backend!=='webgpu'||!explicitPrimaryGpu||!getModelCapabilities(model)?.webgpu)return 0;
 const cores=hints.logicalProcessors??0,memory=hints.deviceMemoryGiB??0;
 if(!Number.isFinite(cores)||!Number.isFinite(memory)||cores<4||memory<(model==='whisper-large-v3'?16:8))return 0;
 return 1;
}
