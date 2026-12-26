import {describe,it,expect} from 'vitest';
import {capGigaLaneBudget,gigaTrialOptions,gigaEncoderContract,floatToHalf,halfToFloat} from './gigaTrial';
import {gigaFp16Encoder,gigaFiles} from '../ml/gigaFiles';
import {emptyGigaCompute,readGigaCompute} from './gigaCompute';

describe('RM GigaAM encoder and lane trials',()=>{
 it('keeps CPU RNNT and INT8 as default; does not increase admitted lanes',()=>{
  expect(gigaTrialOptions('')).toEqual({encoder:'int8',gpuLanes:2,resident:false});
  expect(gigaTrialOptions('#giga-rnnt=gpu')).toMatchObject({resident:true});
  expect(gigaTrialOptions('#giga-encoder=fp16&giga-rnnt=gpu')).toEqual({encoder:'fp16',gpuLanes:1,resident:false});
  expect(capGigaLaneBudget({cpu:2,gpu:1},'gigaam-v4-rnnt','#giga-gpu-lanes=1')).toEqual({cpu:2,gpu:0});
  expect(capGigaLaneBudget({cpu:1,gpu:0},'gigaam-v4-rnnt','#giga-gpu-lanes=2')).toEqual({cpu:1,gpu:0});
  expect(capGigaLaneBudget({cpu:2,gpu:1},'gigaam-v4-rnnt','#giga-encoder=fp16&giga-gpu-lanes=2')).toEqual({cpu:2,gpu:1});
  expect(capGigaLaneBudget({cpu:2,gpu:1},'whisper-small','#giga-gpu-lanes=1')).toEqual({cpu:2,gpu:1});
 });
 it('pins a distinct FP16 cache key and raw ASR contract',()=>{
  expect(gigaFp16Encoder.hash).toHaveLength(64);
  expect(gigaFp16Encoder.hash).not.toBe(gigaFiles['gigaam-v4-rnnt'].encoder.hash);
  expect(gigaEncoderContract('gigaam-v4-rnnt','#giga-encoder=fp16')).not.toBe(gigaEncoderContract('gigaam-v4-rnnt',''));
  expect(gigaEncoderContract('gigaam-multilingual-v2','#giga-encoder=fp16')).toBe('gigaam-rnnt-int8-v1');
 });
 it('converts half precision bit patterns with rounding and range checks',()=>{
  expect(floatToHalf(1)).toBe(0x3c00);expect(floatToHalf(-2)).toBe(0xc000);
  expect(floatToHalf(1+2**-11)).toBe(0x3c00);expect(floatToHalf(2**-24)).toBe(1);
  expect(floatToHalf(65520)).toBe(0x7c00);expect(floatToHalf(-0)).toBe(0x8000);
  expect(halfToFloat(0x3c00)).toBe(1);expect(halfToFloat(1)).toBe(2**-24);
  expect(halfToFloat(0x7e00)).toBeNaN();
 });
 it('exports actual and requested encoder precision independently',()=>{
  const p={...emptyGigaCompute('webgpu',480000),encoderPrecision:'int8',encoderRequested:'fp16',encoderFallback:'gpu-init'};
  expect(readGigaCompute(p)).toEqual(p);
  expect(readGigaCompute({...p,encoderPrecision:'bad'})?.encoderPrecision).toBeUndefined();
 });
});
