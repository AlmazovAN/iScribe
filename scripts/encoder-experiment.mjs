// Never change decoder options or default inference. Fail closed if the pinned
// distribution does not expose the expected unambiguous session construction.
export function patchEncoderExperiment(source){
 const anchor='const session_options = { ...options.session_options };';
 if(source.split(anchor).length!==2)return null;
 const start=source.indexOf(anchor);
 const context=source.slice(Math.max(0,start-8000),start);
 if(!/async function getSession\s*\(/.test(context)||!context.includes('selectedDevice')||!context.includes('fileName'))return null;
 return source.replace(anchor,anchor+`
    if (globalThis.__iscribeEncoderGraphCapture === true && selectedDevice === 'webgpu' && fileName === 'encoder_model') {
        session_options.enableGraphCapture = true;
    }
    if (globalThis.__iscribeEncoderGpuOutput === true && selectedDevice === 'webgpu' && fileName === 'encoder_model' && typeof pretrained_model_name_or_path === 'string' && pretrained_model_name_or_path.includes('/whisper-')) {
        session_options.preferredOutputLocation = { last_hidden_state: 'gpu-buffer' };
    }`);
}
export function encoderExperiment(){
 let applied=false;
 return {
  name:'iscribe-encoder-experiment',
  enforce:'pre',
  transform(code,id){
   if(!id.replaceAll('\\','/').endsWith('/@huggingface/transformers/dist/transformers.web.js'))return null;
   const result=patchEncoderExperiment(code);
   if(result===null){this.warn('ENGINE-02: encoder graph capture experiment unavailable: installed source anchor mismatch');return null}
   applied=true;
   return {code:result,map:null};
  },
  buildEnd(){if(!applied)this.warn('ENGINE-02: no verified encoder experiment transform in this bundle');}
 };
}
