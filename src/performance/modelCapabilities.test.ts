import {describe,it,expect} from 'vitest';
import {getModelCapabilities,modelCapabilities} from './modelCapabilities';
describe('model capability registry',()=>{
 it('covers the five current ASR models',()=>{
  expect(Object.keys(modelCapabilities)).toHaveLength(5);
  expect(getModelCapabilities('gigaam-v4-rnnt')?.parallelWasm).toBe(true);
  expect(getModelCapabilities('gigaam-multilingual-v2')?.parallelWasm).toBe(false);
  expect(getModelCapabilities('gigaam-multilingual-v2')?.webgpu).toBe(false);
  for(const id of ['whisper-base','whisper-small','whisper-large-v3']){
   expect(getModelCapabilities(id)?.family).toBe('whisper');
  }
 });
 it('does not infer capabilities for unknown models',()=>{
  expect(getModelCapabilities('unknown')).toBeNull();
  expect(getModelCapabilities('toString')).toBeNull();
 });
});

import {gpuIntent,executionProfile} from './resourcePolicy';
it('separates GPU intent without reducing medium execution throughput',()=>{
 expect(gpuIntent('eco')).toBe('integrated-preferred');
 expect(gpuIntent('medium')).toBe('integrated-preferred');
 expect(gpuIntent('max')).toBe('discrete-eligible');
 expect(executionProfile('medium')).toBe(executionProfile('max'));
});
