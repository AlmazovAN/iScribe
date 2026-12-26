import {expect,it,vi} from 'vitest';
import {ResourceManager,RESOURCE_MODE_KEY,waitAtBoundary} from './resourceManager';
import {resolveResourcePolicy,boundaryPauseMs,observeWindowPolicy,observeResourcePause,resourceReport} from './resourcePolicy';
import type {DeviceHints} from './profiler';
const device:DeviceHints={logicalProcessors:8,deviceMemoryGiB:8,webGpuApi:true,webNnApi:false,wasmSimd:true,crossOriginIsolated:true,sharedArrayBuffer:true,wasmThreadPrerequisites:true,configuredWasmThreads:null};
it('persists valid modes and tolerates blocked storage',()=>{
 const values=new Map<string,string>();
 const storage={getItem:(key:string)=>values.get(key)??null,setItem:(key:string,value:string)=>{values.set(key,value)}};
 const a=new ResourceManager(storage,device);
 expect(a.selected).toBe('medium');a.select('max');
 expect(new ResourceManager(storage,device).selected).toBe('max');
 values.set(RESOURCE_MODE_KEY,'invalid');
 expect(new ResourceManager(storage,device).selected).toBe('medium');
 const blocked=new ResourceManager({getItem:()=>{throw new Error('blocked')},setItem:()=>{throw new Error('blocked')}},device);
 blocked.select('eco');expect(blocked.selected).toBe('eco');
});
it('computes conservative targets, not applied threads or buffers',()=>{
 const eco=resolveResourcePolicy('eco',device),medium=resolveResourcePolicy('medium',device),max=resolveResourcePolicy('max',device);
 expect([eco.targetWasmThreads,medium.targetWasmThreads,max.targetWasmThreads]).toEqual([1,7,7]);
 expect([eco.targetPrefetchWindows,medium.targetPrefetchWindows,max.targetPrefetchWindows]).toEqual([0,1,1]);
 expect([eco,medium,max].map(p=>boundaryPauseMs(p,2000))).toEqual([300,0,0]);
 expect(resolveResourcePolicy('max',{...device,configuredWasmThreads:1,deviceMemoryGiB:null})).toMatchObject({targetWasmThreads:1,targetPrefetchWindows:0});
 expect(resolveResourcePolicy('max',{...device,deviceMemoryGiB:16}).targetPrefetchWindows).toBe(2);
 expect(boundaryPauseMs(eco,1e9)).toBe(1000);
 expect(boundaryPauseMs(eco,NaN)).toBe(0);
});
it('recovery caps effective mode within the run without changing persisted selection',()=>{
 const manager=new ResourceManager(null,device);manager.select('max');
 manager.restrictAfterRecovery();expect(manager.policy()).toMatchObject({requested:'max',effective:'medium',reasons:expect.arrayContaining(['recovery-cap'])});
 manager.restrictAfterRecovery();expect(manager.policy().effective).toBe('eco');
 manager.beginRun();expect(manager.policy().effective).toBe('max');
});
it('records requested and effective modes, and distinguishes implemented features',()=>{
 const p=resolveResourcePolicy('max',device,'medium');
 const report=resourceReport(observeResourcePause(observeWindowPolicy(undefined,p),30))!;
 expect(report.requestedWindowCounts.max).toBe(1);expect(report.windowCounts.medium).toBe(1);
 expect(report.pauseMs).toBe(30);expect(report.applied.wasmThreadPolicy).toBe(false);
 expect(resourceReport(undefined)).toBeNull();
});
it('boundary delay is interruptible without waiting for the timer',async()=>{
 vi.useFakeTimers();
 try{
  const c=new AbortController();const wait=waitAtBoundary(1000,c.signal);
  const result=expect(wait).rejects.toBeDefined();c.abort();await result;
  expect(vi.getTimerCount()).toBe(0);
 }finally{vi.useRealTimers()}
});

it('adapts only the prefetch depth and respects recovery and explicit profiles',()=>{
 const a=new ResourceManager(null,{...device,deviceMemoryGiB:16,webGpuApi:false});
 a.select('max');const initial=a.policy();expect(initial.targetPrefetchWindows).toBe(2);
 for(let i=0;i<3;i++)a.observePrefetch(true,0);
 const trial=a.policy();
 expect(trial).toMatchObject({requested:'max',effective:'max',targetPrefetchWindows:1,targetWasmThreads:initial.targetWasmThreads,pauseRatio:initial.pauseRatio,reasons:expect.arrayContaining(['prefetch-adaptive'])});
 expect(resourceReport(observeWindowPolicy(undefined,trial))?.lastPolicy.prefetchAdaptation?.phase).toBe('trial-one');
 a.restrictAfterRecovery();expect(a.policy()).toMatchObject({effective:'medium',targetPrefetchWindows:1});
 a.select('eco');expect(a.policy().targetPrefetchWindows).toBe(0);
 a.select('max');expect(a.policy().effective).toBe('medium');
});

it.each(['medium','max'] as const)('%s trials four PCM slots and locks after continued misses',mode=>{
 const a=new ResourceManager(null,device);a.select(mode);
 expect(a.policy().targetPrefetchWindows).toBe(2);
 for(let i=0;i<3;i++)a.observePrefetch(false,120);
 expect(a.policy()).toMatchObject({targetPrefetchWindows:4,maxPrefetchTrial:'expanded',reasons:expect.arrayContaining(['prefetch-max-trial'])});
 for(let i=0;i<3;i++)a.observePrefetch(false,120);
 expect(a.policy()).toMatchObject({targetPrefetchWindows:2,maxPrefetchTrial:'locked-two'});
 for(let i=0;i<6;i++)a.observePrefetch(false,120);
 expect(a.policy().targetPrefetchWindows).toBe(2);
});
it('does not expand lower profiles or unknown memory and recovery caps expansion',()=>{
 for(const hints of [device,{...device,deviceMemoryGiB:null},{...device,deviceMemoryGiB:4}]){
  const a=new ResourceManager(null,hints);a.select('eco');
  for(let i=0;i<4;i++)a.observePrefetch(false,200);
  expect(a.policy().targetPrefetchWindows).toBeLessThanOrEqual(1);
  a.select('max');
  for(let i=0;i<3;i++)a.observePrefetch(false,200);
  expect(a.policy().targetPrefetchWindows).toBe(hints.deviceMemoryGiB===8?4:0);
  a.restrictAfterRecovery();
  expect(a.policy().targetPrefetchWindows).toBeLessThanOrEqual(1);
 }
});
it('runs the default selection like maximum through both recovery steps',()=>{
 const medium=new ResourceManager(null,device),max=new ResourceManager(null,device);
 max.select('max');
 for(const effective of ['max','medium','eco']){
  expect(medium.selected).toBe('medium');
  expect(medium.policy()).toEqual({...max.policy(),requested:'medium'});
  expect(medium.policy().effective).toBe(effective);
  expect(medium.policy().reasons.includes('recovery-cap')).toBe(effective!=='max');
  medium.restrictAfterRecovery();max.restrictAfterRecovery();
 }
});

 
it('PERF-07 keeps normal budgets on unknown heap and restricts optional work on observed pressure',()=>{
 let ratio:number|null=null;
 const manager=new ResourceManager(null,device,()=>ratio);
 manager.select('max');
 expect(manager.sampleMemoryPressure()).toBe(false);
 expect(manager.policy()).toMatchObject({targetPrefetchWindows:2,adaptiveBudget:{auxiliaryAllowed:true,reason:null,observedHeapRatio:null}});
 ratio=.89;expect(manager.sampleMemoryPressure()).toBe(false);
 ratio=.90;expect(manager.sampleMemoryPressure()).toBe(true);
 expect(manager.policy()).toMatchObject({requested:'max',effective:'max',targetPrefetchWindows:0,
  adaptiveBudget:{auxiliaryAllowed:false,reason:'heap-limit',observedHeapRatio:.9,peakHeapRatio:.9},
  reasons:expect.arrayContaining(['adaptive-budget'])});
 ratio=.4;expect(manager.sampleMemoryPressure()).toBe(false);
 manager.select('eco');manager.select('max');
 expect(manager.policy().adaptiveBudget).toMatchObject({auxiliaryAllowed:false,observedHeapRatio:.4,peakHeapRatio:.9});
 expect(manager.noteAllocationFailure()).toBe(true);
 expect(manager.noteAllocationFailure()).toBe(false);
 expect(manager.policy().adaptiveBudget?.reason).toBe('allocation-failure');
 expect(resourceReport(observeWindowPolicy(undefined,manager.policy()))?.lastPolicy.adaptiveBudget?.reason).toBe('allocation-failure');
 manager.beginRun();
 expect(manager.policy().adaptiveBudget).toMatchObject({auxiliaryAllowed:true,reason:null,peakHeapRatio:null});
});


it('PERF-07.1 manager admits two CPU and two GPU sessions in both fast modes under the same budget',()=>{
 let ratio:number|null=null;
 const manager=new ResourceManager(null,device,()=>ratio);
 for(const mode of ['medium','max'] as const){
  manager.select(mode);
  expect(manager.asrLaneBudget('gigaam-v4-rnnt','webgpu',true)).toEqual({cpu:2,gpu:1});
  expect(manager.asrLaneBudget('whisper-small','webgpu',true)).toEqual({cpu:2,gpu:1});
  expect(manager.asrLaneBudget('gigaam-v4-rnnt','webgpu',false)).toEqual({cpu:2,gpu:0});
  expect(manager.asrLaneBudget('gigaam-multilingual-v2','wasm',false)).toEqual({cpu:1,gpu:0});
 }
 manager.select('eco');
 expect(manager.asrLaneBudget('gigaam-v4-rnnt','webgpu',true)).toEqual({cpu:1,gpu:0});
 manager.select('medium');manager.disableAuxiliaryGpu();
 expect(manager.asrLaneBudget('gigaam-v4-rnnt','webgpu',true)).toEqual({cpu:2,gpu:0});
 ratio=.95;manager.sampleMemoryPressure();
 expect(manager.asrLaneBudget('gigaam-v4-rnnt','webgpu',true)).toEqual({cpu:0,gpu:0});
});

it('RM admits only bounded fast-mode lookahead and prioritizes measured free lanes',()=>{
 let ratio=0.1;
 const manager=new ResourceManager(null,device,()=>ratio);
 expect(manager.poolPrefetchAllowed()).toBe(true);
 expect(manager.orderPoolLanes(['wasm','webgpu'])).toEqual(['wasm','webgpu']);
 for(let i=0;i<2;i++){
  manager.observePoolLane('wasm',2000,16000);
  manager.observePoolLane('webgpu',1000,16000);
 }
 expect(manager.orderPoolLanes(['wasm','webgpu'])).toEqual(['webgpu','wasm']);
 manager.select('eco');expect(manager.poolPrefetchAllowed()).toBe(false);
 manager.select('medium');ratio=0.95;manager.sampleMemoryPressure();
 expect(manager.poolPrefetchAllowed()).toBe(false);
 ratio=0.1;manager.sampleMemoryPressure();expect(manager.poolPrefetchAllowed()).toBe(false);
});

it('RM releases idle tail sessions but reserves a CPU for possible GPU retry',()=>{
 const manager=new ResourceManager(null,device);
 expect(manager.idleTailLanes(['webgpu2','wasm','wasm2'],['webgpu'],'webgpu')).toEqual(['webgpu2','wasm2']);
 expect(manager.idleTailLanes(['webgpu','wasm2'],['wasm'],'webgpu')).toEqual(['wasm2']);
});
