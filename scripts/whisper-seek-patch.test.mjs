import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';

const bundle=readFileSync(new URL('../node_modules/@huggingface/transformers/dist/transformers.web.js',import.meta.url),'utf8');
const start=bundle.indexOf('  async _generate_with_seek(');
const end=bundle.indexOf('\n  }',start)+4;
const method=bundle.slice(start,end);
const prefix=90,eos=2,ts=100;
class Tensor{
 constructor(_type,data,dims){Object.assign(this,{data,dims})}
}

async function generate(tokensForPass){
 const ranges=[],trace=[];
 class Base{
  async generate(){
   if(ranges.length>8)throw Error('Unexpected generation loop');
   const generated=tokensForPass(ranges.length-1);
   return [{tolist:()=>[prefix,...generated,eos]}];
  }
 }
 const Model=new Function('Base','Tensor2','globalThis','return class extends Base {'+method+'}')(Base,Tensor,{
  __iscribeObserveWhisperSeek:(...event)=>trace.push(event)
 });
 const model=new Model();
 model.config={max_source_positions:1500};
 const inputs={dims:[1,1,3000],slice(_batch,_mel,[from,to]){
  ranges.push([from,to]);
  return {dims:[1,1,to-from],data:new Float32Array(to-from)};
 }};
 const result=await model._generate_with_seek({inputs,generation_config:{no_timestamps_token_id:ts-1,eos_token_id:eos},init_tokens:[prefix],kwargs:{}});
 return {ranges,trace,tokens:result.data.map(Number)};
}

it('keeps the normal timestamp pass and tokens intact',async()=>{
 const {ranges,trace,tokens}=await generate(()=>[ts,31,ts+100]);
 expect(ranges).toEqual([[0,3000]]);
 expect(trace).toEqual([[0,3000,0,'start'],[0,3000,3000,'advance']]);
 expect(tokens).toEqual([prefix,ts,31,ts+100,eos]);
});

it('recovers a zero seek after a committed prefix by decoding the remaining clips with overlap',async()=>{
 const outputs=[
  [ts,31,ts+400,ts+400,70],
  [ts,71,ts,ts,72],
  [ts,32,ts+200,ts+490,33,ts+560],
  [ts,33,ts+55,ts+100,34,ts+200],
  [ts,35,ts+70]
 ];
 const {ranges,trace,tokens}=await generate(i=>outputs[i]??[]);
 expect(ranges).toEqual([[0,3000],[800,3000],[800,2000],[1800,3000]]);
 expect(trace).toContainEqual([800,3000,800,'invalid-step']);
 expect(trace).toContainEqual([800,2000,1800,'fallback']);
 expect(tokens.filter(t=>t<ts&&t!==prefix&&t!==eos)).toEqual([31,32,33,34]);
});

it('bounds repeated tiny seek advances and records the trigger',async()=>{
 const {trace}=await generate(i=>i<2?[ts,31,ts+1,ts+1,32]:[]);
 expect(trace).toContainEqual([2,3000,4,'short-steps']);
 expect(trace.at(-1)?.[2]).toBe(3000);
});

it('fails safely if a short slice cannot deliver a usable speech interval',async()=>{
 await expect(generate(()=>[ts,31,ts,ts,32])).rejects.toThrow('Whisper timestamp recovery');
});

it('adds real overlap to the 160 ms uncommitted tail and retains only later speech',async()=>{
 const passes=[
  [ts,31,ts+1492,ts+1492,70],
  [ts,71,ts,ts,72],
  [ts+80,31,ts+100,ts+102,32,ts+107,ts+108,77,ts+109]
 ];
 const {ranges,trace,tokens}=await generate(i=>passes[i]??[]);
 expect(ranges).toEqual([[0,3000],[2984,3000],[2784,3000]]);
 expect(trace).toContainEqual([2984,3000,2984,'invalid-step']);
 expect(tokens.filter(t=>t<ts&&t!==prefix&&t!==eos)).toEqual([31,32]);
});
