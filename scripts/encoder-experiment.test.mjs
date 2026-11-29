import {expect,it} from 'vitest';
import {runInNewContext} from 'node:vm';
import {patchEncoderExperiment} from './encoder-experiment.mjs';
const source="async function getSession(fileName, options) { const selectedDevice = 'webgpu'; const session_options = { ...options.session_options }; return session_options; }";
it('inserts an opt-in encoder-only condition',()=>{
 const patched=patchEncoderExperiment(source);
 expect(patched).toContain("selectedDevice === 'webgpu' && fileName === 'encoder_model'");
 expect(patched).toContain('globalThis.__iscribeEncoderGraphCapture === true');
});
it('leaves unknown or ambiguous distributions untouched',()=>{
 expect(patchEncoderExperiment('unknown')).toBeNull();
 expect(patchEncoderExperiment(source+source)).toBeNull();
 expect(patchEncoderExperiment('const session_options = { ...options.session_options };')).toBeNull();
});

it('D-04 FIX applies the encoder option after later session config and retains existing locations',async()=>{
 const code=`async function getSession(pretrained_model_name_or_path,fileName,options) {
   const selectedDevice = options.device;
   const session_options = { ...options.session_options };
   session_options.preferredOutputLocation = { other: 'cpu' };
   const buffer_or_path=null,session_config={};
   return { buffer_or_path, session_options, session_config };
 }`;
 let calls=0;
 const get=runInNewContext(patchEncoderExperiment(code)+';getSession',{__iscribeEncoderGpuOutput:true,__iscribeObserveEncoderOption:()=>{calls++}});
 expect((await get('onnx-community/whisper-small','encoder_model',{device:'webgpu'})).session_options.preferredOutputLocation).toEqual({other:'cpu',last_hidden_state:'gpu-buffer'});
 expect((await get('onnx-community/whisper-small','decoder_model_merged',{device:'webgpu'})).session_options.preferredOutputLocation).toEqual({other:'cpu'});
 expect((await get('onnx-community/whisper-small','encoder_model',{device:'wasm'})).session_options.preferredOutputLocation).toEqual({other:'cpu'});
 expect(calls).toBe(1);
});
