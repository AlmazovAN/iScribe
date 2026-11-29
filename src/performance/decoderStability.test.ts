import {expect,it} from 'vitest';
import {newDecoderTrace,recordDecoderCall} from './decoderTrace';
import {decoderHealth,DecoderStabilityGuard} from './decoderStability';
function sample(ms:number,visibility='visible',generation=1){
 const t=newDecoderTrace(0,1000);t.sessionHookAvailable=true;
 t.host={generation,visibilityStart:visibility,visibilityEnd:visibility,visibilityChanges:[],visibilityDropped:0,renderStart:'static',renderEnd:'static',renderChanges:[],renderDropped:0};
 recordDecoderCall(t,0,700,1,700,null,48,0);
 for(let i=0;i<30;i++)recordDecoderCall(t,800+i*(ms+1),ms,1,ms,1,24,24);
 return t;
}
it('excludes cold-cache starts and isolated slow calls',()=>{
 const t=sample(65);
 t.calls[5][1]=600;t.calls[5][3]=600;
 expect(decoderHealth(t)).toMatchObject({calls:30,medianMs:65,degraded:false});
 expect(decoderHealth(sample(580))).toMatchObject({medianMs:580,slowFraction:1,degraded:true});
});
it('requires complete, comparable session observations',()=>{
 const t=sample(580);
 expect(decoderHealth({...t,dropped:1})).toBeNull();
 expect(decoderHealth({...t,host:undefined})).toBeNull();
 expect(decoderHealth({...t,sessionHookAvailable:false})).toBeNull();
 expect(decoderHealth({...t,calls:t.calls.slice(0,20)})).toBeNull();
 expect(decoderHealth({...t,host:{...t.host!,visibilityChanges:[{atMs:1100,state:'hidden'}]}})).toBeNull();
});
it('allows at most one recovery after two comparable degraded windows',()=>{
 const g=new DecoderStabilityGuard(),slow=decoderHealth(sample(580)),fast=decoderHealth(sample(65));
 expect(g.observe(slow,6)).toBe(false);expect(g.observe(fast,5)).toBe(false);
 expect(g.observe(slow,4)).toBe(false);expect(g.observe(slow,3)).toBe(true);
 g.resetSequence();expect(g.observe(slow,5)).toBe(false);expect(g.observe(slow,4)).toBe(false);
});
it('does not bridge visibility, generation, missing data or the end of a job',()=>{
 const g=new DecoderStabilityGuard();
 expect(g.observe(decoderHealth(sample(580)),6)).toBe(false);
 expect(g.observe(decoderHealth(sample(580,'hidden')),5)).toBe(false);
 expect(g.observe(decoderHealth(sample(580,'hidden',2)),4)).toBe(false);
 expect(g.observe(null,3)).toBe(false);
 expect(g.observe(decoderHealth(sample(580,'hidden',2)),2)).toBe(false);
 expect(g.observe(decoderHealth(sample(580,'hidden',2)),1)).toBe(false);
});
