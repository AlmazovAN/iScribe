import {gpuPowerPreference,type GpuBindingObservation} from '../performance/gpuChoice';
import {createAsrGpu} from './asrGpu';
import {InferenceSession,Tensor,env} from 'onnxruntime-web/webgpu';
import {features,words} from './gigaFeatures';
import {openWeights} from './gigaStorage';
import {gigaSize,type GigaId} from './giga';
import {gigaFiles} from './gigaFiles';
import {emptyGigaCompute} from '../performance/gigaCompute';

const cpuSession=(bytes:Uint8Array)=>InferenceSession.create(bytes,{
 executionProviders:['wasm'],graphOptimizationLevel:'basic',enableCpuMemArena:false
});
const notify=(observation:GpuBindingObservation)=>postMessage({type:'iscribe:gpu-binding',observation});
async function loadEncoder(bytes:Uint8Array,gpu:boolean,high:boolean){
 if(gpu){
  // If a preferred device cannot host the graph, try the baseline before
  // switching to CPU. Release an unsuccessful device before any retry.
  for(const preference of high?[gpuPowerPreference(true),gpuPowerPreference()]:[gpuPowerPreference()]){
   let owner:Awaited<ReturnType<typeof createAsrGpu>>|undefined;
   let encoder:InferenceSession|undefined;
   try{
    owner=await createAsrGpu(preference,notify);
    encoder=await InferenceSession.create(bytes,{
     executionProviders:[{name:'webgpu',device:owner.device}],graphOptimizationLevel:'all',enableCpuMemArena:false
    });
    owner.check();owner.ready();
    return {encoder,backend:'webgpu' as const,checkDevice:owner.check};
   }catch{
    try{await encoder?.release()}catch{/* A lost device can invalidate session disposal. */}
    if(owner){
     owner.fail();owner.release();
    }
   }
  }
 }
 return {encoder:await cpuSession(bytes),backend:'wasm' as const};
}

export async function loadGiga(id:GigaId,gpu:boolean,high=false){
 env.wasm.numThreads=1;
 env.wasm.proxy=false;
 const files=gigaFiles[id],total=gigaSize(id);
 const cache=await openWeights().catch(()=>undefined);
 let loaded=0,requests=0;
 const progress=()=>postMessage({type:'giga-progress',loaded,total,requests});
 async function read(key:keyof typeof files){
  const f=files[key];
  const bytes=new Uint8Array(f.size);
  const local=await cache?.read(f,bytes).catch(()=>false);
  let n=0,last=0;
  if(local){n=f.size;loaded+=n}
  else{
  requests++;
  const response=await fetch(f.url,{credentials:'omit',cache:'no-store'});
  if(!response.ok||!response.body)throw new Error('GigaAM: не удалось получить '+key);
  const reader=response.body.getReader();
  for(;;){
   const {done,value}=await reader.read();
   if(done)break;
   bytes.set(value,n);n+=value.length;loaded+=value.length;
   if(n-last>=2097152){progress();last=n}
  }
  }
  progress();
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
  if(n!==f.size||hash!==f.hash){
   await cache?.invalidate(f);
   throw new Error('GigaAM: повреждён файл '+key+'. Повторите загрузку.');
  }
  if(!local)await cache?.write(f,bytes).catch(error=>console.warn('GigaAM cache',key,String(error)));
  return bytes;
 }
 try{
 const vocab=new TextDecoder().decode(await read('vocab')).trimEnd().split(/\r?\n/).map(line=>line.slice(0,line.lastIndexOf(' ')));
 const blank=vocab.indexOf('<blk>');
 if(blank<0)throw new Error('GigaAM: отсутствует словарь');
 const decoder=await cpuSession(await read('decoder')),joint=await cpuSession(await read('joint'));
 const encoderBytes=await read('encoder');
 const {encoder,backend,checkDevice}=await loadEncoder(encoderBytes,gpu&&id==='gigaam-v4-rnnt',high);
 // ORT has copied the verified file into its own memory. Drop the external
 // staging allocation before another worker starts loading the same weights.
 const buffer=encoderBytes.buffer as ArrayBuffer&{transfer?:(size:number)=>ArrayBuffer};
 buffer.transfer?.(0);
 const multi=id==='gigaam-multilingual-v2';
 const int=(x:number,dims:number[])=>new Tensor('int64',BigInt64Array.of(BigInt(x)),dims);
 const state=()=>new Tensor('float32',new Float32Array(320),[1,1,320]);
 const run=async(audio:Float32Array,language:string)=>{
  if(audio.length<320)return {segments:[],profile:undefined};
  const started=performance.now(),profile=emptyGigaCompute(backend,audio.length);
  const melStarted=performance.now();
  const {frames,data}=features(audio);
  profile.melMs=performance.now()-melStarted;profile.melFrames=frames;
  const inputs:Record<string,Tensor>={audio_signal:new Tensor('float32',data,[1,64,frames]),length:int(frames,[1])};
  if(multi){
   const vector=new Float32Array(32);vector[language==='en'?2:1]=1;
   inputs.language_vector=new Tensor('float32',vector,[1,32]);
  }
  checkDevice?.();
  const encoderStarted=performance.now();
  const {encoded,encoded_len}=await encoder.run(inputs);
  profile.encoderMs=performance.now()-encoderStarted;
  checkDevice?.();
  const width=encoded.dims[1],stride=encoded.dims[2],frame=new Float32Array(width);
  const enc=new Tensor('float32',frame,[1,width,1]);
  const tokens:{piece:string,time:number}[]=[];
  let h:Tensor=state(),c:Tensor=state(),dec:Tensor|undefined,last=blank;
  const values=encoded.data as Float32Array;
  profile.encodedValues=values.length;profile.encodedFrames=Number(encoded_len.data[0]);
  for(let t=0;t<profile.encodedFrames;t++){
   const copyStarted=performance.now();
   for(let j=0;j<width;j++)frame[j]=values[j*stride+t];
   profile.frameCopyMs+=performance.now()-copyStarted;
   for(let step=0;step<(multi?3:10);step++){
    if(!dec){
     const decoderStarted=performance.now();
     const result=await decoder.run({x:int(last,[1,1]),'h.1':h,'c.1':c});
     profile.decoderMs+=performance.now()-decoderStarted;profile.decoderCalls++;
     const [d,hn,cn]=['dec','h','c'];
     h=result[hn];c=result[cn];
     dec=new Tensor('float32',result[d].data as Float32Array,[1,320,1]);
    }
    const jointStarted=performance.now();
    const logits=(await joint.run({enc,dec})).joint.data as Float32Array;
    profile.jointMs+=performance.now()-jointStarted;profile.jointCalls++;profile.logitValues+=logits.length;
    const argmaxStarted=performance.now();
    let best=0;
    for(let i=1;i<logits.length;i++)if(logits[i]>logits[best])best=i;
    profile.argmaxMs+=performance.now()-argmaxStarted;
    if(best===blank)break;
    tokens.push({piece:vocab[best],time:t*.04});
    last=best;dec=undefined;
   }
  }
  const formatStarted=performance.now(),segments=words(tokens,audio.length/16000);
  profile.formatMs=performance.now()-formatStarted;profile.workerMs=performance.now()-started;
  return {segments,profile};
 };
 return {backend,run};
 }finally{cache?.close()}
}
