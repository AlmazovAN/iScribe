import {expect,it} from 'vitest';
import {observeAsrCompute,asrComputeReport} from './asrCompute';
it('PERF-08 records observed simultaneous logical lanes, never inferring overlap from separate peaks',()=>{
 const base={requestedMode:'medium' as const,effectiveMode:'max' as const,activeGpuSessions:2};
 const a=observeAsrCompute(undefined,base);
 expect(asrComputeReport(a)?.fourLaneOverlapObserved).toBeUndefined();
 const b=observeAsrCompute(a,{...base,activeWindows:{cpu:2,gpu:1}});
 const c=observeAsrCompute(b,{...base,activeWindows:{cpu:1,gpu:2}});
 expect(c).toMatchObject({peakActiveCpuWindows:2,peakActiveGpuWindows:2,peakConcurrentWindows:3,fourLaneOverlapObserved:false});
 const d=observeAsrCompute(c,{...base,activeWindows:{cpu:2,gpu:2}});
 expect(d).toMatchObject({peakConcurrentWindows:4,fourLaneOverlapObserved:true});
 expect(observeAsrCompute(d,base).fourLaneOverlapObserved).toBe(true);
});
