import {expect,it} from 'vitest';
import {AdaptiveBudget} from './adaptiveBudget';
import {asrAuxiliaryLimit,resolveResourcePolicy} from './resourcePolicy';
import type {DeviceHints} from './profiler';
const device:DeviceHints={logicalProcessors:8,deviceMemoryGiB:16,webGpuApi:true,webNnApi:false,wasmSimd:true,crossOriginIsolated:true,sharedArrayBuffer:true,wasmThreadPrerequisites:true,configuredWasmThreads:null};
it('PERF-07 ignores invalid observations and never derives free RAM from heap',()=>{
 const budget=new AdaptiveBudget();
 for(const ratio of [null,NaN,Infinity,-1,1.1])expect(budget.observe(ratio)).toBe(false);
 expect(budget.snapshot()).toEqual({auxiliaryAllowed:true,reason:null,observedHeapRatio:null,peakHeapRatio:null});
 budget.allocationFailure();
 expect(budget.snapshot()).toMatchObject({auxiliaryAllowed:false,reason:'allocation-failure',observedHeapRatio:null});
});
it('PERF-07 pressure blocks auxiliary CPU lanes for every supported ASR model without reducing the main mode',()=>{
 const budget=new AdaptiveBudget();budget.observe(.95);
 for(const model of ['whisper-base','whisper-small','whisper-large-v3','gigaam-v4-rnnt','gigaam-multilingual-v2']){
  const policy=resolveResourcePolicy('max',device);
  expect(asrAuxiliaryLimit(model,policy,device,'wasm')).toBeGreaterThan(0);
  expect(asrAuxiliaryLimit(model,{...policy,adaptiveBudget:budget.snapshot()},device,'wasm')).toBe(0);
  expect(policy.effective).toBe('max');
 }
});
