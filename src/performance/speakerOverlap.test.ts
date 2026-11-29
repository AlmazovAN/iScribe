import {expect,it} from 'vitest';
import {overlapAdmission,readOverlapRequest,type OverlapAdmission,MAX_OVERLAP_PCM_BYTES} from './speakerOverlap';
const valid:OverlapAdmission={enabled:true,eligible:true,maxMode:true,webgpu:true,deviceMemoryGiB:8,logicalProcessors:12,availableMiB:4096,pcmBytes:47236608};
it('D-03 denies unknown or insufficient memory rather than treating virtual commit as free RAM',()=>{
 expect(overlapAdmission(valid)).toBe('admitted');
 expect(overlapAdmission({...valid,availableMiB:1024})).toBe('headroom');
 expect(overlapAdmission({...valid,availableMiB:NaN})).toBe('headroom');
 expect(overlapAdmission({...valid,deviceMemoryGiB:null})).toBe('device-hints');
 expect(overlapAdmission({...valid,deviceMemoryGiB:4})).toBe('device-hints');
 expect(overlapAdmission({...valid,pcmBytes:MAX_OVERLAP_PCM_BYTES+4})).toBe('pcm-limit');
});
it('D-03 is opt-in and denies non-WebGPU or incompatible jobs',()=>{
 expect(readOverlapRequest('')).toEqual({enabled:false,availableMiB:0});
 expect(readOverlapRequest('#speaker-overlap=1&speaker-headroom-mb=4096')).toEqual({enabled:true,availableMiB:4096});
 expect(overlapAdmission({...valid,enabled:false})).toBe('disabled');
 expect(overlapAdmission({...valid,eligible:false})).toBe('ineligible-job');
 expect(overlapAdmission({...valid,maxMode:false})).toBe('mode');
 expect(overlapAdmission({...valid,webgpu:false})).toBe('backend');
 expect(overlapAdmission({...valid,availableMiB:0})).toBe('headroom');
});
