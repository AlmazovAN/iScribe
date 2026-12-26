import {afterEach,expect,it,vi} from 'vitest';
import {ModelManager} from './manager';
import {emptyGigaCompute} from '../performance/gigaCompute';
import {emptyGigaGpuProbe} from '../performance/gigaGpuProbe';

const calls=vi.hoisted(()=>({gpu:[] as boolean[],stall:false,fallback:false,success:false,probe:undefined as unknown,order:[] as string[],diagnostics:[] as boolean[]}));
vi.mock('./worker?worker',()=>({default:class extends EventTarget{
 terminate(){calls.order.push('terminate')}
 postMessage(data:{type:string;gpu:boolean;diagnostics?:boolean}){
  if(data.type==='giga-run'){
   calls.diagnostics.push(data.diagnostics===true);
   if(calls.success){this.dispatchEvent(new MessageEvent('message',{data:{type:'giga-result',segments:[],backend:'webgpu',profile:{version:1,encoderBackend:'webgpu',pcmSamples:16000,workerMs:15,melMs:1,encoderMs:3,frameCopyMs:0,decoderMs:4,jointMs:6,argmaxMs:1,formatMs:0,melFrames:99,encodedFrames:24,encodedValues:100,decoderCalls:2,jointCalls:24,logitValues:1000,extra:'private'}}}));return}
   this.dispatchEvent(new MessageEvent('message',{data:{type:'giga-error',message:'ORT kernel failure'}}));
   return;
  }
  if(data.type==='giga-gpu-probe'){calls.order.push('probe');this.dispatchEvent(new MessageEvent('message',{data:{type:'giga-result',segments:[],gpuProbe:calls.probe}}));return}
  if(data.type!=='giga-init')return;
  calls.order.push('init');calls.gpu.push(data.gpu);
  if(data.gpu&&calls.stall){
   this.dispatchEvent(new MessageEvent('message',{data:{type:'giga-progress',loaded:10,total:10,requests:0}}));
   return;
  }
  const backend=data.gpu&&!calls.fallback?'webgpu':'wasm';
  this.dispatchEvent(new MessageEvent('message',{data:{type:'giga-result',segments:[],backend}}));
 }
}}));
const v4='gigaam-v4-rnnt';
afterEach(()=>{calls.gpu=[];calls.order=[];calls.diagnostics=[];calls.probe=undefined;calls.stall=calls.fallback=calls.success=false;vi.useRealTimers()});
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

it('passes only validated GigaAM timing and count fields from a successful Worker run',async()=>{
 const manager=new ModelManager();calls.success=true;await manager.prepare(v4);
 await manager.transcribe(new Float32Array(16000),false,()=>{});
 expect(manager.lastGigaCompute).toEqual({...emptyGigaCompute('webgpu',16000),workerMs:15,melMs:1,encoderMs:3,decoderMs:4,jointMs:6,argmaxMs:1,melFrames:99,encodedFrames:24,encodedValues:100,decoderCalls:2,jointCalls:24,logitValues:1000});
 calls.success=false;
 await expect(manager.transcribe(new Float32Array(16000),false,()=>{})).rejects.toBeDefined();
 expect(manager.lastGigaCompute).toBeUndefined();
});

it('passes detailed logging only when the caller enables it',async()=>{
 const manager=new ModelManager();calls.success=true;await manager.prepare(v4);
 await manager.transcribe(new Float32Array(16000),false,()=>{});
 manager.gigaDetailedLogging=true;
 await manager.transcribe(new Float32Array(16000),false,()=>{});
 expect(calls.diagnostics).toEqual([false,true]);
 manager.cancel();
});

it('RM-04.2 retires the opt-in probe Worker before the ordinary ASR Worker starts',async()=>{
 vi.stubGlobal('location',{hash:'#giga-gpu-probe=1'});
 try{
  const manager=new ModelManager();
  vi.spyOn(manager,'cached').mockResolvedValue(true);
  calls.probe=emptyGigaGpuProbe('low-power','completed');
  expect((await manager.prepare(v4)).backend).toBe('webgpu');
  expect(calls.order).toEqual(['probe','terminate','init']);
  expect(manager.lastGigaGpuProbe).toEqual(calls.probe);
  await manager.prepare(v4);expect(calls.order.filter(x=>x==='probe')).toHaveLength(1);
  manager.cancel();
 }finally{vi.unstubAllGlobals()}
});
