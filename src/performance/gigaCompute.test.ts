import {expect,it} from 'vitest';
import {emptyGigaCompute,readGigaCompute} from './gigaCompute';
it('roundtrips only numeric GigaAM observations and rejects malformed or oversized data',()=>{
 const profile={...emptyGigaCompute('webgpu',480000),workerMs:2000,encoderMs:700,decoderCalls:10,jointCalls:20,logitValues:1000};
 expect(readGigaCompute({...profile,text:'private',extra:[1]})).toEqual(profile);
 expect(readGigaCompute({...profile,encoderMs:NaN})).toBeUndefined();
 expect(readGigaCompute({...profile,pcmSamples:480001})).toBeUndefined();
 expect(readGigaCompute({...profile,decoderCalls:21})).toBeUndefined();
 expect(readGigaCompute(undefined)).toBeUndefined();
});
