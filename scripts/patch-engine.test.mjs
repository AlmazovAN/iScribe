import {it,expect} from 'vitest';
import {patchedContent} from './patch-engine.mjs';
import {readFileSync} from 'node:fs';
it('accepts only an exact original/patched dependency and is idempotent',()=>{
 const specs=JSON.parse(readFileSync(new URL('./engine-patches.json',import.meta.url),'utf8'));
 for(const spec of specs){const current=readFileSync(new URL('../node_modules/@yourdevice/engine/'+spec.file,import.meta.url),'utf8');expect(patchedContent(current,spec)).toBe(current);expect(()=>patchedContent('unknown source',spec)).toThrow(/refused/)}
});

it('reports byte progress for both Whisper weights and revises it for late external data',()=>{
 const source=readFileSync(new URL('../node_modules/@yourdevice/engine/dist/worker.js',import.meta.url),'utf8');
 const start=source.indexOf('function handleDownloadProgress(');
 const end=source.indexOf('export async function handleInit(',start);
 const events=[];
 const report=new Function('abortedRequestIds','downloadProgressByRequest','send',
  source.slice(start,end)+';return handleDownloadProgress')(new Set(),new Map(),event=>events.push(event));
 const update=(file,loaded,total)=>{
  report('init','whisper-large-v3',{file,loaded,total});
  return events.at(-1);
 };
 expect(update('onnx/encoder_model_fp16.onnx',307,600).totalBytes).toBe(0);
 expect(update('onnx/decoder_model_merged_q4.onnx',100,400)).toMatchObject({loadedBytes:407,totalBytes:1000});
 expect(update('onnx/encoder_model_fp16.onnx_data',1,0).totalBytes).toBe(0);
 expect(update('onnx/encoder_model_fp16.onnx_data',2,100)).toMatchObject({loadedBytes:409,totalBytes:1100});
});
