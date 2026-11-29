// Never change decoder options or default inference. Fail closed if the pinned
// distribution does not expose the expected unambiguous session construction.
export function patchEncoderExperiment(source){
 const anchor='const session_options = { ...options.session_options };';
 if(source.split(anchor).length!==2)return null;
 const start=source.indexOf(anchor);
 const context=source.slice(Math.max(0,start-8000),start);
 if(!/async function getSession\s*\(/.test(context)||!context.includes('selectedDevice')||!context.includes('fileName'))return null;
 const residency=`
    if (globalThis.__iscribeEncoderGpuOutput === true && selectedDevice === 'webgpu' && fileName === 'encoder_model' && typeof pretrained_model_name_or_path === 'string' && pretrained_model_name_or_path.includes('/whisper-')) {
        const previous = session_options.preferredOutputLocation;
        if (previous == null || typeof previous === 'object') {
            session_options.preferredOutputLocation = { ...previous, last_hidden_state: 'gpu-buffer' };
            globalThis.__iscribeObserveEncoderOption?.();
        }
    }`;
 const tail='return { buffer_or_path, session_options, session_config };';
 const late=source.split(tail).length===2&&source.indexOf(tail)>start;
 const result=source.replace(anchor,anchor+`
    if (globalThis.__iscribeEncoderGraphCapture === true && selectedDevice === 'webgpu' && fileName === 'encoder_model') {
        session_options.enableGraphCapture = true;
    }`+(late?'':residency));
 return late?result.replace(tail,residency+'\\n    '+tail):result;
}
export function encoderExperiment(){
 let applied=false;
 return {
  name:'iscribe-encoder-experiment',
  enforce:'pre',
  transform(code,id){
   const path=id.replaceAll('\\\\','/').split('?')[0];
   if(!/\/@huggingface\/transformers\/(?:dist\/transformers(?:\.web)?\.js|src\/models\/session\.js)$/.test(path))return null;
   const result=patchEncoderExperiment(code);
   if(result===null){this.warn('ENGINE-02: encoder experiments unavailable: installed source anchor mismatch');return null}
   applied=true;
   return {code:result,map:null};
  },
  buildEnd(){if(!applied)this.warn('ENGINE-02: no verified encoder experiment transform in this bundle');}
 };
}
