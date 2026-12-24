import {afterEach,expect,it,vi} from 'vitest';
import {ModelManager} from './manager';

const calls=vi.hoisted(()=>({gpu:[] as boolean[],stall:false,fallback:false}));
vi.mock('./worker?worker',()=>({default:class extends EventTarget{
 terminate(){}
 postMessage(data:{type:string;gpu:boolean}){
  if(data.type==='giga-run'){
   this.dispatchEvent(new MessageEvent('message',{data:{type:'giga-error',message:'ORT kernel failure'}}));
   return;
  }
  if(data.type!=='giga-init')return;
  calls.gpu.push(data.gpu);
  if(data.gpu&&calls.stall){
   this.dispatchEvent(new MessageEvent('message',{data:{type:'giga-progress',loaded:10,total:10,requests:0}}));
   return;
  }
  const backend=data.gpu&&!calls.fallback?'webgpu':'wasm';
  this.dispatchEvent(new MessageEvent('message',{data:{type:'giga-result',segments:[],backend}}));
 }
}}));
const v4='gigaam-v4-rnnt';
afterEach(()=>{calls.gpu=[];calls.stall=calls.fallback=false;vi.useRealTimers()});
it('selects WebGPU for v4, respects forced WASM and keeps multilingual on CPU',async()=>{
 const manager=new ModelManager();
 expect((await manager.prepare(v4)).backend).toBe('webgpu');
 expect((await manager.prepare(v4,{wasmOnly:true})).backend).toBe('wasm');
 manager.gigaGpu=false;
 expect((await manager.prepare(v4)).backend).toBe('wasm');
 manager.gigaGpu=true;
 expect((await manager.prepare('gigaam-multilingual-v2')).backend).toBe('wasm');
 expect(calls.gpu).toEqual([true,false,false]);
});
it('reports the actual fallback backend',async()=>{
 calls.fallback=true;
 const manager=new ModelManager();
 expect((await manager.prepare(v4)).backend).toBe('wasm');
 expect(manager.capabilities?.active).toBe('wasm');
});
it('replaces a stalled GPU worker once after weights arrive',async()=>{
 vi.useFakeTimers();
 calls.stall=true;
 const manager=new ModelManager();
 const pending=manager.prepare(v4);
 await vi.advanceTimersByTimeAsync(61000);
 expect((await pending).backend).toBe('wasm');
 expect(calls.gpu).toEqual([true,false]);
});

it('classifies GigaAM WebGPU runtime errors for per-window recovery',async()=>{
 const manager=new ModelManager();
 await manager.prepare(v4);
 await expect(manager.transcribe(new Float32Array(16000),false,()=>{})).rejects.toMatchObject({code:'transcribe-failed'});
});
