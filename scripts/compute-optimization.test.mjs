import {expect,it} from 'vitest';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {runInNewContext} from 'node:vm';
import process from 'node:process';
import {patchComputeWorker,patchComputeDiarize,patchComputeClustering} from './compute-optimization.mjs';
const source=name=>readFileSync(new URL('../node_modules/@yourdevice/engine/dist/'+name,import.meta.url),'utf8');
it('D-04 transforms the actually installed pinned engine and checks generated JS syntax',()=>{
 for(const [name,patch] of [['worker.js',patchComputeWorker],['diarize.js',patchComputeDiarize],['clustering.js',patchComputeClustering]]){
  const original=source(name),transformed=patch(original);
  expect(transformed).not.toBe(original);
  expect(()=>execFileSync(process.execPath,['--input-type=module','--check'],{input:transformed})).not.toThrow();
 }
});
it('refuses unknown distribution anchors',()=>{
 for(const patch of [patchComputeWorker,patchComputeDiarize,patchComputeClustering])expect(()=>patch('unknown')).toThrow();
});
it('keeps the original linkage summation and deterministic labels',()=>{
 const original=source('clustering.js');
 const load=code=>runInNewContext(code.replaceAll('export function ','function ')+'\n;agglomerative');
 const a=load(original),b=load(patchComputeClustering(original));
 let seed=123456;
 const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296};
 for(const n of [0,1,2,8,25]){
  for(let trial=0;trial<5;trial++){
   const rows=Array.from({length:n},()=>Float32Array.from({length:16},()=>rand()*2-1));
   for(const threshold of [0,.3,.6,1,2])expect(Array.from(b(rows,threshold))).toEqual(Array.from(a(rows,threshold)));
  }
 }
 const tied=[[1,0],[1,0],[0,1],[0,1]];
 expect(Array.from(b(tied,.6))).toEqual(Array.from(a(tied,.6)));
});

it('disables the inner chunking only for eligible bounded Small/WebGPU requests',()=>{
 const transformed=patchComputeWorker(source('worker.js'));
 const start=transformed.indexOf('const asrOptions ='),end=transformed.indexOf('globalThis.__iscribeObserveAsrOptions?.(',start);
 expect(start).toBeGreaterThanOrEqual(0);expect(end).toBeGreaterThan(start);
 const program=transformed.slice(start,end)+';asrOptions';
 const options=(enabled,model,backend,length,multilingual=true)=>runInNewContext(program,{__iscribeSingleChunk:enabled,activeModelId:model,activeDevice:backend,WINDOW_SECONDS:30,TARGET_SAMPLE_RATE:16000,audio:{length},spec:{multilingual},options:{task:'transcribe',language:'ru'}});
 expect(options(true,'whisper-small','webgpu',480000)).toMatchObject({chunk_length_s:0,return_timestamps:true,language:'ru'});
 expect(options(true,'whisper-small','webgpu',480001).chunk_length_s).toBe(30);
 expect(options(true,'whisper-tiny','webgpu',480000).chunk_length_s).toBe(30);
 expect(options(true,'whisper-small','wasm',480000).chunk_length_s).toBe(30);
 expect(options(false,'whisper-small','webgpu',480000).chunk_length_s).toBe(30);
 expect(transformed.match(/__iscribeObserveAsrPipeline\?\.\(/g)).toHaveLength(2);
});
