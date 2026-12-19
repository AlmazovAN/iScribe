import {decoderIdentity} from '../decoderDiagnostics';
import {expect,it} from 'vitest';
import {overlapAdmission,overlapJobBlock,readOverlapRequest,SpeakerOverlapGuard,type OverlapAdmission,MAX_OVERLAP_PCM_BYTES} from './speakerOverlap';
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

it.each(['whisper-small','whisper-base'] as const)('%s D-03 FIX distinguishes validated frame recovery from inference recovery or unverified PCM',model=>{
 const job:Parameters<typeof overlapJobBlock>[0]={
  params:{model,language:'ru',diarize:true},
  decoderIdentity:decoderIdentity('ffmpeg','full'),
  fullDecodeRecoveries:1,fullFrameRecoveryExpectedSamples:960000,
  audioCheck:{status:'passed',checkedAt:1,report:{pcmSamples:960000,durationSeconds:60,windowCount:3,quietWindows:0,nearClippedWindows:0,peakAbsolute:0}},
  recoveryLedger:{revision:1,serial:5,totalRecoveries:1,operations:{
   'full-decode':{unit:0,cycle:1,attempts:2,done:true},asr:{unit:1,cycle:1,attempts:1,done:true}}}
 };
 expect(overlapJobBlock(job,false,false,960000)).toBeNull();
 expect(overlapJobBlock({...job,audioCheck:undefined},false,false,960000)).toBe('pcm-unverified');
 expect(overlapJobBlock(job,false,false,959999)).toBe('pcm-unverified');
 expect(overlapJobBlock({...job,fullFrameRecoveryExpectedSamples:undefined},false,false,960000)).toBe('other-recovery');
 const ledger=job.recoveryLedger!;
 expect(overlapJobBlock({...job,recoveryLedger:{...ledger,totalRecoveries:2,operations:{...ledger.operations,asr:{unit:1,cycle:1,attempts:2,done:true}}}},false,false,960000)).toBe('asr-recovery');
 expect(overlapJobBlock({...job,recoveryLedger:{...ledger,totalRecoveries:2}},false,false,960000)).toBe('other-recovery');
});
