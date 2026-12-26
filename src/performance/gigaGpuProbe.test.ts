import {expect,it} from 'vitest';
import {emptyGigaGpuProbe,gigaGpuProbeRequested,readGigaGpuProbe} from './gigaGpuProbe';
it('RM-04.2 is opt-in and does not infer a successful graph from provider intent',()=>{
 expect(gigaGpuProbeRequested('')).toBe(false);
 expect(gigaGpuProbeRequested('#giga-gpu-probe=0')).toBe(false);
 expect(gigaGpuProbeRequested('#memory-profile=1&giga-gpu-probe=1')).toBe(true);
 const report=emptyGigaGpuProbe('low-power','completed');
 expect(readGigaGpuProbe({...report,privateData:'discard'})).toEqual(report);
 expect(report.stages.encoder.run).toBe('not-tested');
 const passed={...report,stages:{...report.stages,joint:{...report.stages.joint,run:'passed',location:'gpu-buffer',kernelEvents:1,kernelTypes:['MatMul']}}};
 expect(readGigaGpuProbe(passed)).toEqual(passed);
 expect(readGigaGpuProbe({...passed,stages:{...passed.stages,joint:{...passed.stages.joint,kernelTypes:['arbitrary text']}}})).toBeUndefined();
 expect(readGigaGpuProbe({...report,jointArgmaxMatchesReadback:'true'})).toBeUndefined();
});
