import {expect,it,vi} from 'vitest';
import {Tensor,WhisperTimeStampLogitsProcessor} from '@huggingface/transformers';
import {fastWhisperTimestamp,installWhisperTuning,emptyEngineMetrics,timestampFastRequested} from './engineTuning';
import {emptyGpuKernelSample,readGpuKernelSample,mergeGpuProfile} from './gpuProfile';
it('matches the installed Whisper timestamp processor including masks and exceptional logits',()=>{
 const rules={no_timestamps_token_id:15,timestamp_begin:16,begin_index:2,eos_token_id:12};
 const config={eos_token_id:12,no_timestamps_token_id:15,max_initial_timestamp_index:4} as ConstructorParameters<typeof WhisperTimeStampLogitsProcessor>[0];
 const reference=new WhisperTimeStampLogitsProcessor(config,[1,2]);
 let seed=719;
 const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296};
 for(const ids of [[1n,2n],[1n,2n,16n],[1n,2n,16n,17n],[1n,2n,3n,16n],[1n,2n,16n,3n],[1n,2n,3n,4n]]){
  for(let trial=0;trial<100;trial++){
   const input=Float32Array.from({length:32},()=>Math.fround((random()-0.5)*40));
   if(trial===0)input.fill(-Infinity);
   if(trial===1)input[3]=NaN;
   if(trial===2)input[17]=Infinity;
   if(trial===3)input.fill(0);
   if(trial===4)input.fill(-Infinity,16);
   const expected=new Tensor('float32',input.slice(),[1,input.length]);
   reference._call([ids],expected);
   const actual=input.slice();
   expect(fastWhisperTimestamp(actual,ids,rules)).toBe(true);
   expect(actual).toEqual(expected.data);
  }
 }
});
it('refuses unsupported rules without mutating logits',()=>{
 const logits=new Float32Array([1,2,3]);
 expect(fastWhisperTimestamp(logits,[1n],{no_timestamps_token_id:1,timestamp_begin:99,begin_index:0,eos_token_id:0})).toBe(false);
 expect([...logits]).toEqual([1,2,3]);
});
it('releases owned GPU encoder outputs after sequential passes including generation failure',async()=>{
 const dispose=vi.fn();
 class Timestamp{_call(){return null}}
 class Model{
  async _prepare_encoder_decoder_kwargs_for_generation(){return {encoder_outputs:{location:'gpu-buffer',dispose}}}
  async generate(){await this._prepare_encoder_decoder_kwargs_for_generation();await this._prepare_encoder_decoder_kwargs_for_generation();throw Error('test')}
 }
 const m=emptyEngineMetrics();installWhisperTuning(Timestamp,Model,()=>m,()=>false,()=>true);
 await expect(new Model().generate()).rejects.toThrow('test');
 expect(dispose).toHaveBeenCalledTimes(2);expect(m.encoderCalls).toBe(2);expect(m.gpuEncoderOutputs).toBe(2);
});
it('retains bounded per-window observations and rejects malformed counters',()=>{
 const sample={...emptyGpuKernelSample(),engine:{encoderCalls:2,encoderMs:3,gpuEncoderOutputs:1,timestampFastCalls:5}};
 const parsed=readGpuKernelSample(sample);expect(parsed).toEqual(sample);
 expect(readGpuKernelSample({...sample,engine:{...sample.engine,gpuEncoderOutputs:3}})?.engine).toBeUndefined();
 let summary=mergeGpuProfile(undefined,parsed,1);
 for(let i=2;i<=160;i++)summary=mergeGpuProfile(summary,parsed,i);
 expect(summary.engine?.encoderCalls).toBe(320);
 expect(summary.engineWindows).toHaveLength(150);
 expect(summary.engineWindows?.[0].window).toBe(1);
});

it('D-04.1 enables fast timestamps only on the default Small/WebGPU/Max route and supports explicit control',()=>{
 expect(timestampFastRequested('','whisper-small','webgpu','max',false)).toBe(true);
 expect(timestampFastRequested('#memory-profile=1','whisper-small','webgpu','max',false)).toBe(true);
 expect(timestampFastRequested('#timestamp-fast=0','whisper-small','webgpu','max',false)).toBe(false);
 expect(timestampFastRequested('','whisper-small','wasm','max',false)).toBe(false);
 expect(timestampFastRequested('','whisper-tiny','webgpu','max',false)).toBe(false);
 expect(timestampFastRequested('','whisper-small','webgpu','medium',false)).toBe(false);
 expect(timestampFastRequested('#timestamp-fast=1','whisper-small','wasm','max',false)).toBe(true);
 expect(timestampFastRequested('#timestamp-fast=1','whisper-small','webgpu','max',true)).toBe(false);
});
