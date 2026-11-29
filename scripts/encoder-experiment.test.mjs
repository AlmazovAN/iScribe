import {expect,it} from 'vitest';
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
