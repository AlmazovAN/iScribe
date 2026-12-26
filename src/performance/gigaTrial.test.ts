import {describe,it,expect} from 'vitest';
import {floatToHalf,halfToFloat} from './gigaTrial';
import {gigaFp16Encoder,gigaFiles} from '../ml/gigaFiles';
import {emptyGigaCompute,readGigaCompute} from './gigaCompute';

describe('RM GigaAM encoder and lane trials',()=>{
 it('keeps the parked FP16 file separate from the INT8 cache key',()=>{
  expect(gigaFp16Encoder.hash).toHaveLength(64);
  expect(gigaFp16Encoder.hash).not.toBe(gigaFiles['gigaam-v4-rnnt'].encoder.hash);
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
