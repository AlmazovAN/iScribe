import {expect,it,vi} from 'vitest';
import {Tensor} from '@huggingface/transformers';
import {attachEmbeddingBatch,newSpeakerBatchStats} from './speakerBatch';
type Runner=((pcm:Float32Array)=>Promise<Float32Array>)&{batch?:(audio:Float32Array[])=>Promise<Float32Array[]>};
const pair=[new Float32Array([1,2]),new Float32Array([3,4])];
const processor=async(pcm:Float32Array)=>({features:new Tensor('float32',pcm.slice(),[1,pcm.length])});
it('accepts a two-window batch only after exact comparison against single-window inference',async()=>{
 const runner:Runner=vi.fn(async(pcm:Float32Array)=>pcm.slice());
 const model=vi.fn(async(inputs:Record<string,Tensor>)=>({embeddings:new Tensor('float32',(inputs.features.data as Float32Array).slice(),[2,2])}));
 const stats=newSpeakerBatchStats();
 attachEmbeddingBatch(runner,processor,model,stats);
 expect(await runner.batch!(pair)).toEqual(pair);
 expect(stats.calibrations).toBe(1);expect(stats.singleCalls).toBe(2);
 expect(await runner.batch!(pair)).toEqual(pair);
 expect(stats.accepted).toBe(2);expect(stats.singleCalls).toBe(2);
 expect(model).toHaveBeenCalledTimes(2);
});
it('uses original single results and disables batching after numerical mismatch',async()=>{
 const runner:Runner=vi.fn(async(pcm:Float32Array)=>pcm.slice());
 const model=vi.fn(async()=>({embeddings:new Tensor('float32',new Float32Array(4),[2,2])}));
 const stats=newSpeakerBatchStats();attachEmbeddingBatch(runner,processor,model,stats);
 expect(await runner.batch!(pair)).toEqual(pair);expect(await runner.batch!(pair)).toEqual(pair);
 expect(model).toHaveBeenCalledTimes(1);expect(stats.fallbacks).toBe(1);expect(stats.fallbackReason).toBe(3);expect(stats.accepted).toBe(0);
});
it('falls back on model rejection and keeps tail window ordering',async()=>{
 const runner:Runner=vi.fn(async(pcm:Float32Array)=>pcm.slice());
 const model=vi.fn(async()=>{throw Error('batch unsupported')});
 const stats=newSpeakerBatchStats();attachEmbeddingBatch(runner,processor,model,stats);
 expect(await runner.batch!(pair)).toEqual(pair);
 expect(await runner.batch!([pair[0]])).toEqual([pair[0]]);
 expect(stats.singleCalls).toBe(3);expect(stats.fallbacks).toBe(1);expect(stats.fallbackReason).toBe(2);expect(model).toHaveBeenCalledTimes(1);
});
