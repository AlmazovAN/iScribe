import {expect,it} from 'vitest';
import {emptyGpuKernelSample,observeGpuKernel,readGpuKernelSample,mergeGpuProfile} from './gpuProfile';
import {emptyPerformanceProfile,performanceReport} from './profiler';
it('aggregates callbacks without retaining operator names, raw events or invalid durations',()=>{
 const s=emptyGpuKernelSample();
 observeGpuKernel(s,{startTime:10,endTime:20,kernelName:'private'});
 observeGpuKernel(s,{startTime:20,endTime:25});
 observeGpuKernel(s,{startTime:30,endTime:20});
 observeGpuKernel(s,{startTime:0,endTime:Infinity});
 expect(s).toEqual({events:4,timedEvents:2,rawDurationSum:15,rawDurationMax:10});
 expect(readGpuKernelSample({...s,private:'not exported'})).toEqual(s);
 expect(readGpuKernelSample({...s,timedEvents:5})).toBeNull();
 expect(readGpuKernelSample({...s,rawDurationSum:NaN})).toBeNull();
 const p=mergeGpuProfile(mergeGpuProfile(undefined,s),null);
 const r=performanceReport({...emptyPerformanceProfile(),gpuProfile:p})!;
 expect(r.executionEvidence).toMatchObject({gpuKernelEvents:4,status:'kernel-events-observed',operatorAssignment:null,cpuFallbackOperators:null,actualAdapter:null,gpuKernelProfile:{requestedWindows:2,reportedWindows:1,timestampUnit:'unverified'}});
 expect(JSON.stringify(r)).not.toContain('private');
});
it('does not interpret missing events as GPU inactivity',()=>{
 const r=performanceReport({...emptyPerformanceProfile(),gpuProfile:mergeGpuProfile(undefined,emptyGpuKernelSample())})!;
 expect(r.executionEvidence.gpuKernelEvents).toBeNull();
 expect(r.executionEvidence.status).toBe('unverified');
 expect(r.executionEvidence.gpuKernelProfile?.reportedWindows).toBe(1);
});
