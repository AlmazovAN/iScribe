import {expect,it} from 'vitest';
import {newDecoderTrace,recordDecoderCall,readDecoderTrace,boundDecoderTrace,summarizeDecoderTrace,DECODER_TRACE_LIMIT} from './decoderTrace';
import {installWhisperTuning,emptyEngineMetrics} from './engineTuning';
import {emptyGpuKernelSample,readGpuKernelSample,mergeGpuProfile} from './gpuProfile';
it('records and bounds decoder observations without inventing session timing',()=>{
 const t=newDecoderTrace(10,100);
 for(let i=0;i<DECODER_TRACE_LIMIT+2;i++)recordDecoderCall(t,10+i,i%2?500:60,0,0,null,24,24);
 expect(t.calls).toHaveLength(DECODER_TRACE_LIMIT);expect(t.dropped).toBe(2);
 expect(readDecoderTrace(t)).toEqual(t);
 expect(readDecoderTrace({...t,calls:[[0,1,1,null,null,0,0]]})).toBeUndefined();
 expect(boundDecoderTrace(t,2).dropped).toBe(DECODER_TRACE_LIMIT);
 expect(summarizeDecoderTrace(t).criticalCalls).toBe(DECODER_TRACE_LIMIT/2);
});
it('observes decoder session runs and cache residency without reading data or changing result',async()=>{
 class Timestamp{_call(){return null}}
 const result={'present.0.decoder.key':{location:'gpu-buffer',get data(){throw Error('must not read')}},'present.0.encoder.key':{location:'cpu'}};
 class Model{
  sessions={decoder_model_merged:{async run(_feeds:unknown){void _feeds;return result}}};
  async _prepare_encoder_decoder_kwargs_for_generation(){return {}}
  async generate(){return this.forward()}
  async forward(){return this.sessions.decoder_model_merged.run({'past_key_values.0.decoder.key':{location:'cpu',dims:[0]},'past_key_values.0.encoder.key':{location:'gpu-buffer',dims:[1]}})}
 }
 const trace=newDecoderTrace(),m={...emptyEngineMetrics(),decoderTrace:trace};
 installWhisperTuning(Timestamp,Model,()=>m,()=>false);
 expect(await new Model().generate()).toBe(result);
 expect(m.decoderCalls).toBe(1);expect(trace.sessionHookAvailable).toBe(true);
 expect(trace.kvInputs).toEqual([[0,0,0,1],[1,0,0,0]]);
 expect(trace.kvOutputs).toEqual([[1,0,0,0],[0,1,0,0]]);
 expect(readDecoderTrace(trace)?.firstSessionElapsedMs).toBeGreaterThanOrEqual(0);
 expect(trace.calls[0].slice(2,3)).toEqual([1]);expect(trace.calls[0].slice(5)).toEqual([1,1]);
 const sample=readGpuKernelSample({...emptyGpuKernelSample(),engine:m});
 expect(mergeGpuProfile(undefined,sample,1).engineWindows?.[0].decoderTrace?.calls).toEqual(trace.calls);
});
