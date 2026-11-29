import {expect,it} from 'vitest';
import {overlapAdmission,readOverlapRequest,SpeakerOverlapGuard,type OverlapAdmission,MAX_OVERLAP_PCM_BYTES} from './speakerOverlap';
const valid:OverlapAdmission={enabled:true,eligible:true,maxMode:true,webgpu:true,deviceMemoryGiB:8,logicalProcessors:12,availableMiB:4096,pcmBytes:47236608};
it('D-03 denies measured insufficient headroom and weak device hints',()=>{
 expect(overlapAdmission(valid)).toBe('admitted');
 expect(overlapAdmission({...valid,availableMiB:1024})).toBe('headroom');
 expect(overlapAdmission({...valid,availableMiB:NaN})).toBe('headroom');
 expect(overlapAdmission({...valid,deviceMemoryGiB:null})).toBe('device-hints');
 expect(overlapAdmission({...valid,deviceMemoryGiB:4})).toBe('device-hints');
 expect(overlapAdmission({...valid,pcmBytes:MAX_OVERLAP_PCM_BYTES+4})).toBe('pcm-limit');
});
it('D-03 enables automatic trials without fabricating a RAM measurement',()=>{
 expect(readOverlapRequest('')).toEqual({enabled:true,availableMiB:null});
 expect(readOverlapRequest('#memory-profile=1')).toEqual({enabled:true,availableMiB:null});
 expect(readOverlapRequest('#speaker-overlap=0')).toEqual({enabled:false,availableMiB:null});
 expect(overlapAdmission({...valid,availableMiB:null})).toBe('admitted');
 expect(readOverlapRequest('#speaker-overlap=1&speaker-headroom-mb=4096')).toEqual({enabled:true,availableMiB:4096});
 expect(overlapAdmission({...valid,enabled:false})).toBe('disabled');
 expect(overlapAdmission({...valid,eligible:false})).toBe('ineligible-job');
 expect(overlapAdmission({...valid,maxMode:false})).toBe('mode');
 expect(overlapAdmission({...valid,webgpu:false})).toBe('backend');
 expect(overlapAdmission({...valid,availableMiB:0})).toBe('headroom');
});

it('D-03 AUTO stops after two comparable slower windows, not after a single spike',()=>{
 const baseline={generation:1,visibility:'visible',calls:100,medianMs:60,slowFraction:0,degraded:false};
 const guard=new SpeakerOverlapGuard(baseline);
 const slow={...baseline,medianMs:130};
 expect(guard.observe(slow)).toBe(false);
 expect(guard.observe({...slow,visibility:'hidden'})).toBe(false);
 expect(guard.observe(slow)).toBe(false);
 expect(guard.observe(slow)).toBe(true);
 expect(new SpeakerOverlapGuard(null).observe(slow)).toBe(false);
});
