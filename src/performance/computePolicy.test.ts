import {expect,it} from 'vitest';
import {computeTrialEnabled,readSpeakerCompute} from './computePolicy';
it('automatically enables trials in max only, with opt-out and a latched fallback',()=>{
 expect(computeTrialEnabled('','max')).toBe(true);
 expect(computeTrialEnabled('#memory-profile=1','max')).toBe(true);
 expect(computeTrialEnabled('#compute-trial=0','max')).toBe(false);
 expect(computeTrialEnabled('#compute-trial=1','medium')).toBe(false);
 expect(computeTrialEnabled('#compute-trial=1','max',true)).toBe(false);
});
it('validates bounded numeric speaker evidence without exposing payloads',()=>{
 const s={requested:true,attached:true,attempts:2,accepted:1,fallbacks:1,calibrations:1,singleCalls:4,batchMs:120,singleMs:230,fallbackReason:2};
 expect(readSpeakerCompute({...s,text:'private'})).toEqual(s);
 expect(readSpeakerCompute({...s,accepted:3})).toBeNull();
 expect(readSpeakerCompute({...s,fallbackReason:4})).toBeNull();
});
