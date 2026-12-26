import {expect,it} from 'vitest';
import {emptyGigaOrtSample,observeGigaOrtKernel,readGigaOrtSample} from './gigaOrtProfile';
import {emptyGigaCompute,readGigaCompute} from './gigaCompute';

it('distinguishes no callback evidence from measured kernel timing, and retains bounded types',()=>{
 const sample=emptyGigaOrtSample(true);
 expect(readGigaOrtSample(sample)?.status).toBe('no-events');
 observeGigaOrtKernel(sample,{kernelType:'MatMul',startTime:100,endTime:130,private:'ignored'});
 observeGigaOrtKernel(sample,{kernelType:'MatMul',startTime:150,endTime:170});
 observeGigaOrtKernel(sample,{kernelType:'Cast',startTime:2,endTime:1});
 expect(sample).toMatchObject({status:'observed',events:3,timedEvents:2,rawDurationSum:50,rawDurationMax:30,kernelTypes:[{type:'MatMul',events:2,rawDurationSum:50},{type:'Cast',events:1,rawDurationSum:0}]});
 for(let i=0;i<30;i++)observeGigaOrtKernel(sample,{kernelType:'Op'+i});
 expect(sample.kernelTypes).toHaveLength(24);
 sample.queueStatus='passed';sample.queueDrainMs=0.25;
 expect(readGigaOrtSample(sample)).toEqual(sample);
 expect(readGigaOrtSample({...sample,queueDrainMs:null})).toBeUndefined();
 expect(readGigaOrtSample({...sample,status:'no-events'})).toBeUndefined();
 expect(readGigaOrtSample({...sample,kernelTypes:[{type:'bad name',events:1,rawDurationSum:0}]})).toBeUndefined();
});

it('preserves bounded phase and output metrics without mistaking bytes for measured transfers',()=>{
 const profile={...emptyGigaCompute('webgpu',480000),encoderInputBuildMs:0.1,encoderRunMs:15,encoderInputDisposeMs:0.2,encoderDataAccessMs:0.3,encoderOutputDisposeMs:0.4,encoderOutputLocation:'cpu',encoderOutputBytes:2304000,ortSample:emptyGigaOrtSample(false)};
 expect(readGigaCompute(profile)).toEqual(profile);
 expect(readGigaCompute({...profile,encoderRunMs:NaN,encoderOutputBytes:-1})?.encoderRunMs).toBeUndefined();
 expect(readGigaCompute({...profile,ortSample:{...profile.ortSample,events:1}})?.ortSample).toBeUndefined();
});
