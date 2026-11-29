import {describe,it,expect} from 'vitest';
import {MemoryTimeline,MemoryWindow,memoryRequested,tensorFootprint,type MemoryPoint} from './memoryProfiler';
describe('MEM-01 memory telemetry',()=>{
 it('is opt-in only',()=>{
  expect(memoryRequested('#memory-profile=1')).toBe(true);
  expect(memoryRequested('#memory-profile=0')).toBe(false);
  expect(memoryRequested('')).toBe(false);
 });
 it('keeps bounded ordered snapshots and counts dropped points',()=>{
  const t=new MemoryTimeline(2);
  const p=(atMs:number):MemoryPoint=>({atMs,event:'sample',mainHeapBytes:null,activeWorkers:0});
  t.push(p(1));t.push(p(2));t.push(p(3));
  expect(t.snapshot()).toEqual({dropped:1,points:[p(2),p(3)]});
  t.snapshot().points[0].atMs=9;expect(t.snapshot().points[0].atMs).toBe(2);
 });
 it('counts unique KV outputs and estimates bytes without touching data',()=>{
  const gpu={location:'gpu-buffer',type:'float16',dims:[1,12,10,64],get data(){throw Error('must not read')}};
  const cpu={location:'cpu',type:'float32',dims:[1,2]};
  expect(tensorFootprint({present_a:gpu,present_alias:gpu,present_b:cpu,logits:gpu})).toEqual({gpuTensorBytes:15360,cpuTensorBytes:8,gpuTensorCount:1,cpuTensorCount:1,unknownTensorCount:0,cpuEmptyTensorCount:0,cpuNonemptyTensorCount:1});
 });
 it('uses null for unsupported shape rather than inventing bytes and reports peaks, not cumulative sums',()=>{
  const w=new MemoryWindow();expect(w.report().gpuTensorBytes).toBeNull();
  w.observe({present_a:{location:'gpu-buffer',type:'float32',dims:[4]}});
  w.observe({present_a:{location:'gpu-buffer',type:'float32',dims:[2]}});
  expect(w.report()).toMatchObject({calls:2,gpuTensorBytes:16,gpuTensorCount:1});
  w.observe({present_a:{location:'gpu-buffer',type:'unsupported',dims:[4]}});
  expect(w.report()).toMatchObject({gpuTensorBytes:null,unknownTensorCount:1});
 });
});

it('D-04.1 measures empty CPU KV separately and encoder logical bytes without reading data',()=>{
 const w=new MemoryWindow();
 w.observe({present_empty:{location:'cpu',type:'float16',dims:[1,12,0,64]},present_nonempty:{location:'cpu',type:'float32',dims:[2]}});
 expect(w.report()).toMatchObject({cpuTensorBytes:8,cpuEmptyTensorCount:1,cpuNonemptyTensorCount:1,encoderCpuBytes:null,encoderGpuBytes:null});
 w.observeEncoder({location:'cpu',type:'float32',dims:[1,1500,768],get data(){throw Error('must not read')}});
 w.observeEncoder({location:'gpu-buffer',type:'float16',dims:[1,1500,768]});
 expect(w.report()).toMatchObject({encoderCalls:2,encoderCpuBytes:4608000,encoderGpuBytes:2304000,encoderUnknownCount:0});
 w.observeEncoder(undefined);
 expect(w.report()).toMatchObject({encoderCalls:3,encoderCpuBytes:null,encoderGpuBytes:null,encoderUnknownCount:1});
});
