import {expect,it} from 'vitest';
import {DEFAULT_RENDER_MODE,effectiveRenderMode,stateDuring,readRenderMode} from './renderIsolation';
import {newDecoderTrace,recordDecoderCall,summarizeRenderStates} from './decoderTrace';
it('defaults to static and isolates only while recognizing',()=>{
 expect(DEFAULT_RENDER_MODE).toBe('static');
 expect(effectiveRenderMode('isolated',false)).toBe('static');
 expect(effectiveRenderMode('isolated',true)).toBe('isolated');
 expect(effectiveRenderMode('normal',true)).toBe('normal');
 expect(readRenderMode(null)).toBe('unavailable');
});
it('does not attribute calls crossing a state change to either stable condition',()=>{
 expect(stateDuring('visible',[{atMs:15,state:'hidden'}],10,20)).toBe('transition');
 expect(stateDuring('visible',[{atMs:15,state:'hidden'}],15,20)).toBe('hidden');
 expect(stateDuring('visible',[{atMs:20,state:'hidden'}],10,20)).toBe('visible');
 const trace=newDecoderTrace(0,1000);
 trace.host={generation:1,visibilityStart:'visible',visibilityEnd:'hidden',visibilityChanges:[{atMs:1150,state:'hidden'}],visibilityDropped:0,renderStart:'normal',renderEnd:'static',renderChanges:[{atMs:1150,state:'static'}],renderDropped:0};
 recordDecoderCall(trace,0,50,1,49,null,24,24);
 recordDecoderCall(trace,100,70,1,69,50,24,24);
 recordDecoderCall(trace,180,60,1,59,10,24,24);
 expect(summarizeRenderStates(trace)).toMatchObject({'visible/normal':{count:1,meanMs:50},'transition/transition':{count:1,meanMs:70},'hidden/static':{count:1,meanMs:60}});
 trace.host.visibilityDropped=1;
 expect(summarizeRenderStates(trace)).toHaveProperty('unavailable/normal');
});
