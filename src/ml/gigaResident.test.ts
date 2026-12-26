import {describe,it,expect} from 'vitest';
import {sameGigaTokens,gigaArgmaxShader,gigaResidentSlower} from './gigaResident';
import {emptyGigaCompute,readGigaCompute} from '../performance/gigaCompute';

describe('GigaAM resident RNNT',()=>{
 it('requires matching pieces and frame timing for the CPU reference',()=>{
  const a=[{piece:'a',time:0.04},{piece:'b',time:0.08}];
  expect(sameGigaTokens(a,[...a])).toBe(true);
  expect(sameGigaTokens(a,[a[0]])).toBe(false);
  expect(sameGigaTokens(a,[a[0],{piece:'b',time:0.12}])).toBe(false);
  expect(sameGigaTokens(a,[a[0],{piece:'c',time:0.08}])).toBe(false);
 });
 it('only rejects a materially slower measured path',()=>{
  expect(gigaResidentSlower(1200,700)).toBe(true);
  expect(gigaResidentSlower(950,800)).toBe(false);
  expect(gigaResidentSlower(220,100)).toBe(false);
  expect(gigaResidentSlower(500,700)).toBe(false);
 });
 it('bounds the GPU argmax to the real vocabulary and uses first-max ties',()=>{
  expect(gigaArgmaxShader(1025)).toContain('i<1025u');
  expect(gigaArgmaxShader(1025)).toContain('ids[other]<ids[lane]');
  expect(()=>gigaArgmaxShader(0)).toThrow();
  expect(()=>gigaArgmaxShader(65537)).toThrow();
 });
 it('preserves bounded route and paired timings in telemetry',()=>{
  const p={...emptyGigaCompute('webgpu',480000),rnntPath:'cpu',residentFallback:'slower',residentTrialMs:1200,referenceTrialMs:700};
  expect(readGigaCompute(p)).toEqual(p);
  expect(readGigaCompute({...p,residentTrialMs:Infinity,referenceTrialMs:-1})?.residentTrialMs).toBeUndefined();
  expect(readGigaCompute({...p,residentFallback:'arbitrary'} )?.residentFallback).toBeUndefined();
 });
});
