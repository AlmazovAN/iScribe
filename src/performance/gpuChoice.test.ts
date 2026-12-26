import {expect,it,vi,afterEach} from 'vitest';
import {chooseGpu,faster} from './gpuChoice';
import * as bench from './gpuBenchmark';
const timing={matrix:1,copy:1,parallel:1,fp32:1,fp16:null,timestamp:false,gbPerSecond:null,dispatchMs:1};
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals()});
it('requires a consistent gain and rejects regressions or invalid samples',()=>{
 expect(faster(timing,timing)).toBe(false);
 const fast={...timing,fp32:.5,matrix:.5,parallel:.7};
 expect(faster(timing,fast)).toBe(true);
 expect(faster(timing,{...fast,copy:1.5})).toBe(false);
 expect(faster(timing,{...fast,copy:0})).toBe(false);
});
it('handles missing GPU and refused requests',async()=>{
 expect((await chooseGpu('m',undefined)).high).toBe(false);
 const gpu={requestAdapter:vi.fn().mockRejectedValue(Error())} as unknown as GPU;
 expect((await chooseGpu('m',gpu)).high).toBe(false);
});
it('compares adapters, caches per model and allows a fresh probe',async()=>{
 vi.stubGlobal('navigator',{userAgent:'test'});
 const store=new Map();
 vi.stubGlobal('localStorage',{getItem:store.get.bind(store),setItem:store.set.bind(store)});
 const requestAdapter=vi.fn(async (options?:GPURequestAdapterOptions)=>({
  info:{vendor:'test',device:options?.powerPreference==='high-performance'?'high':'low'},
  features:new Set(['shader-f16']),limits:{maxBufferSize:123}
 }));
 const gpu={requestAdapter} as unknown as GPU;
 const run=vi.spyOn(bench,'benchmark').mockResolvedValue(timing);
 expect(await chooseGpu('a',gpu)).toMatchObject({high:false,standard:{fp16:true,limits:{maxBufferSize:123}}});
 expect(requestAdapter).toHaveBeenLastCalledWith({powerPreference:'high-performance'});
 expect((await chooseGpu('a',gpu)).cached).toBe(true);
 expect(run).toHaveBeenCalledTimes(2);
 await chooseGpu('b',gpu);
 await chooseGpu('a',gpu,true);
 expect(run).toHaveBeenCalledTimes(6);
});
it('does not benchmark indistinguishable reported adapters',async()=>{
 const adapter={info:{vendor:'test',device:'same'},features:new Set(),limits:{}};
 const requestAdapter=vi.fn().mockResolvedValue(adapter);
 const run=vi.spyOn(bench,'benchmark').mockResolvedValue(timing);
 expect(await chooseGpu('a',{requestAdapter} as unknown as GPU)).toMatchObject({high:false,reason:'physical-adapter-unconfirmed',evidence:{comparison:'matching-reported-info'}});
 expect(run).not.toHaveBeenCalled();
});
