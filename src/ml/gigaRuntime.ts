import {gpuPowerPreference,type GpuBindingObservation} from '../performance/gpuChoice';
import {createAsrGpu} from './asrGpu';
import {InferenceSession,Tensor,env} from 'onnxruntime-web/webgpu';
import {features,words} from './gigaFeatures';
import {openWeights} from './gigaStorage';
import {gigaSize,type GigaId} from './giga';
import {gigaFiles,gigaFp16Encoder} from './gigaFiles';
import {emptyGigaCompute,type GigaComputeObservation} from '../performance/gigaCompute';
import {emptyGigaOrtSample,observeGigaOrtKernel,type GigaOrtSample} from '../performance/gigaOrtProfile';
import {floatToHalf,halfToFloat,type GigaEncoderPrecision} from '../performance/gigaTrial';
import {createGigaResident,sameGigaTokens,gigaResidentSlower,type GigaToken} from './gigaResident';

const cpuSession=(bytes:Uint8Array)=>InferenceSession.create(bytes,{
 executionProviders:['wasm'],graphOptimizationLevel:'basic',enableCpuMemArena:false
});
const notify=(observation:GpuBindingObservation)=>postMessage({type:'iscribe:gpu-binding',observation});
async function tryGpuEncoder(bytes:Uint8Array,high:boolean,resident:boolean,fp16=false){
  // If a preferred device cannot host the graph, try the baseline before
  // switching to CPU. Release an unsuccessful device before any retry.
  for(const preference of high?[gpuPowerPreference(true),gpuPowerPreference()]:[gpuPowerPreference()]){
   let owner:Awaited<ReturnType<typeof createAsrGpu>>|undefined;
   let encoder:InferenceSession|undefined;
   try{
    owner=await createAsrGpu(preference,notify);
    if(fp16&&!owner.device.features.has('shader-f16'))throw new Error('FP16 GPU feature unavailable');
    encoder=await InferenceSession.create(bytes,{
     executionProviders:[{name:'webgpu',device:owner.device}],graphOptimizationLevel:'all',enableCpuMemArena:false,preferredOutputLocation:{encoded:resident?'gpu-buffer':'cpu',encoded_len:'cpu'}
    });
    if(fp16)await checkFp16Encoder(encoder);
    owner.check();owner.ready();
    return {encoder,backend:'webgpu' as const,checkDevice:owner.check,owner};
   }catch{
    try{await encoder?.release()}catch{/* A lost device can invalidate session disposal. */}
    if(owner){
     owner.fail();owner.release();
    }
   }
  }
 return undefined;
}
const inputKind=(session:InferenceSession)=>(session.inputMetadata[session.inputNames.indexOf('audio_signal')] as {type?:string}|undefined)?.type;
function encoderInput(session:InferenceSession,data:Float32Array,frames:number){
 const dims=[1,64,frames];
 if(inputKind(session)!=='float16')return new Tensor('float32',data,dims);
 const Native=(globalThis as unknown as {Float16Array?:new(data:Float32Array)=>Uint16Array}).Float16Array;
 return new Tensor('float16',Native?new Native(data):Uint16Array.from(data,floatToHalf),dims);
}
async function encoderValues(encoded:Tensor){
 const values=await encoded.getData();
 if(encoded.type==='float32')return values as Float32Array;
 if(encoded.type!=='float16')throw new Error('Unsupported Encoder output type');
 return values instanceof Uint16Array?Float32Array.from(values,halfToFloat):Float32Array.from(values as ArrayLike<number>);
}
async function checkFp16Encoder(encoder:InferenceSession){
 const frames=99,inputs={audio_signal:encoderInput(encoder,new Float32Array(64*frames).fill(Math.log(1e-9)),frames),length:new Tensor('int64',BigInt64Array.of(BigInt(frames)),[1])};
 let output:InferenceSession.OnnxValueMapType|undefined;
 try{
  output=await encoder.run(inputs);
  const {encoded,encoded_len}=output,len=Number(encoded_len.data[0]);
  if(encoded.dims.length!==3||encoded.dims[0]!==1||encoded.dims[1]!==768||!Number.isSafeInteger(len)||len<1||len>encoded.dims[2])throw new Error('Incompatible FP16 Encoder shape');
  const data=await encoderValues(encoded);if(data.length!==768*encoded.dims[2]||!data.every(Number.isFinite))throw new Error('Invalid FP16 Encoder values');
 }finally{for(const t of Object.values(inputs))t.dispose();for(const t of Object.values(output??{}))t.dispose()}
}
function dropBytes(bytes:Uint8Array){const buffer=bytes.buffer as ArrayBuffer&{transfer?:(size:number)=>ArrayBuffer};buffer.transfer?.(0);}


export async function loadGiga(id:GigaId,gpu:boolean,high=false,requested:GigaEncoderPrecision='int8',residentRequested=false){
 env.wasm.numThreads=1;
 env.wasm.proxy=false;
 const files=gigaFiles[id],baseTotal=gigaSize(id);
 const gpuV4=gpu&&id==='gigaam-v4-rnnt',tryFp16=gpuV4&&requested==='fp16';
 let total=baseTotal+(tryFp16?gigaFp16Encoder.size-files.encoder.size:0);
 const cache=await openWeights().catch(()=>undefined);
 let loaded=0,requests=0;
 const progress=()=>postMessage({type:'giga-progress',loaded,total,requests});
 async function read(key:keyof typeof files,f:{url:string;size:number;hash:string}=files[key]){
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
 const decoderBytes=await read('decoder'),jointBytes=await read('joint');
 let selected:Awaited<ReturnType<typeof tryGpuEncoder>>=undefined;
 let encoderPrecision:GigaEncoderPrecision='int8';
 let encoderFallback:GigaComputeObservation['encoderFallback'];
 if(tryFp16){
  let bytes:Uint8Array|undefined;
  const sharedLoaded=loaded;
  try{
   bytes=await read('encoder',gigaFp16Encoder);
   selected=await tryGpuEncoder(bytes,high,false,true);
   if(selected)encoderPrecision='fp16';else encoderFallback='gpu-init';
  }catch{encoderFallback='download-or-validation'}
  finally{if(bytes)dropBytes(bytes)}
  if(!selected){total=baseTotal;loaded=sharedLoaded;progress()}
 }
 let fallbackEncoder:InferenceSession|undefined;
 if(!selected){
  const bytes=await read('encoder');
  try{
   selected=gpuV4?await tryGpuEncoder(bytes,high,residentRequested&&requested==='int8'):undefined;
   if(!selected)fallbackEncoder=await cpuSession(bytes);
  }finally{dropBytes(bytes)}
 }
 const encoder=selected?.encoder??fallbackEncoder!;
 const backend=selected?.backend??'wasm';
 const checkDevice=selected?.checkDevice,owner=selected?.owner;
 const multi=id==='gigaam-multilingual-v2';
 const int=(x:number,dims:number[])=>new Tensor('int64',BigInt64Array.of(BigInt(x)),dims);
 const state=()=>new Tensor('float32',new Float32Array(320),[1,1,320]);
 let resident:Awaited<ReturnType<typeof createGigaResident>>|undefined;
 let residentFailure: GigaComputeObservation['residentFallback'];
 if(owner&&residentRequested&&requested==='int8')try{resident=await createGigaResident(owner,decoderBytes,jointBytes,vocab,blank)}catch{residentFailure='initialization'}
 let cpu:Promise<{decoder:InferenceSession;joint:InferenceSession}>|undefined;
 const cpuGraphs=()=>cpu??=(async()=>{
  const decoder=await cpuSession(decoderBytes);
  try{return {decoder,joint:await cpuSession(jointBytes)}}catch(error){await decoder.release();throw error}
 })();
 // Preserve the existing WASM path and its initialization behavior.
 if(!resident)await cpuGraphs();
 let comparisons=0,completedWindows=0,ortSampleTaken=false;
 const runCpu=async(encoded:Tensor,frames:number,profile:GigaComputeObservation)=>{
  const {decoder,joint}=await cpuGraphs();
  const width=encoded.dims[1],stride=encoded.dims[2],frame=new Float32Array(width);
  const enc=new Tensor('float32',frame,[1,width,1]);
  const tokens:GigaToken[]=[];
  let h:Tensor=state(),c:Tensor=state(),dec:Tensor|undefined,decOriginal:Tensor|undefined,last=blank;
  try{
  const accessStarted=performance.now();
  const values=await encoderValues(encoded);
  profile.encoderDataAccessMs=performance.now()-accessStarted;
  profile.encodedValues=values.length;profile.encodedFrames=frames;
  for(let t=0;t<profile.encodedFrames;t++){
   const copyStarted=performance.now();
   for(let j=0;j<width;j++)frame[j]=values[j*stride+t];
   profile.frameCopyMs+=performance.now()-copyStarted;
   for(let step=0;step<(multi?3:10);step++){
    if(!dec){
     const decoderStarted=performance.now();
     const x=int(last,[1,1]);
     let result:InferenceSession.OnnxValueMapType;
     try{result=await decoder.run({x,'h.1':h,'c.1':c})}finally{x.dispose()}
     profile.decoderMs+=performance.now()-decoderStarted;profile.decoderCalls++;
     const [d,hn,cn]=['dec','h','c'];
     h.dispose();c.dispose();h=result[hn];c=result[cn];
     dec=new Tensor('float32',result[d].data as Float32Array,[1,320,1]);decOriginal=result[d];
    }
    const jointStarted=performance.now();
    const result=await joint.run({enc,dec});const logits=result.joint.data as Float32Array;
    profile.jointMs+=performance.now()-jointStarted;profile.jointCalls++;profile.logitValues+=logits.length;
    const argmaxStarted=performance.now();
    let best=0;
    for(let i=1;i<logits.length;i++)if(logits[i]>logits[best])best=i;
    profile.argmaxMs+=performance.now()-argmaxStarted;
    for(const tensor of Object.values(result))tensor.dispose();
    if(best===blank)break;
    tokens.push({piece:vocab[best],time:t*.04});
    last=best;dec.dispose();decOriginal?.dispose();dec=undefined;decOriginal=undefined;
   }
  }
  return tokens;}finally{h.dispose();c.dispose();dec?.dispose();decOriginal?.dispose();enc.dispose()}
 };
 const run=async(audio:Float32Array,language:string,diagnostics=false)=>{
  if(audio.length<320)return {segments:[],profile:undefined};
  const started=performance.now(),profile=emptyGigaCompute(backend,audio.length);
  const melStarted=performance.now();
  const {frames,data}=features(audio);
  profile.melMs=performance.now()-melStarted;profile.melFrames=frames;
  profile.encoderPrecision=encoderPrecision;profile.encoderRequested=gpuV4?requested:'int8';
  if(encoderFallback)profile.encoderFallback=encoderFallback;
  const inputStarted=performance.now();
  const inputs:Record<string,Tensor>={audio_signal:encoderPrecision==='fp16'?encoderInput(encoder,data,frames):new Tensor('float32',data,[1,64,frames]),length:int(frames,[1])};
  if(multi){
   const vector=new Float32Array(32);vector[language==='en'?2:1]=1;
   inputs.language_vector=new Tensor('float32',vector,[1,32]);
  }
  profile.encoderInputBuildMs=performance.now()-inputStarted;
  checkDevice?.();
  // One warmed, labelled sample per Worker; no extra synchronization on ordinary windows.
  let ortSample:GigaOrtSample|undefined,priorProfiling:typeof env.webgpu.profiling|undefined,profilingInstalled=false,sampleActive=false;
  if(diagnostics&&owner&&completedWindows>=1&&!ortSampleTaken){
   ortSampleTaken=true;ortSample=emptyGigaOrtSample(owner.device.features.has('timestamp-query'));
   if(ortSample.timestampQuery)try{
    const sample=ortSample;priorProfiling=env.webgpu.profiling;
    env.webgpu.profiling={mode:'default',ondata:data=>{if(sampleActive)observeGigaOrtKernel(sample,data)}};
    profilingInstalled=true;sampleActive=true;
   }catch{ortSample.status='setup-error'}
  }
  const restoreProfiling=()=>{sampleActive=false;if(profilingInstalled)try{env.webgpu.profiling=priorProfiling??{mode:'off'}}catch{/* telemetry must not break inference */}};
  const encoderStarted=performance.now();
  let output:InferenceSession.OnnxValueMapType;
  try{
   output=await encoder.run(inputs);profile.encoderRunMs=performance.now()-encoderStarted;
  }catch(error){
   restoreProfiling();
   if(!profilingInstalled||!owner)throw error;
   owner.check();
   // If instrumentation caused the run to fail, retry once with the normal
   // configuration. The sample is labelled and excluded from clean timings.
   ortSample=emptyGigaOrtSample(owner.device.features.has('timestamp-query'));
   ortSample.status='setup-error';ortSample.retryWithoutProfiling=true;
   output=await encoder.run(inputs);profile.encoderRunMs=performance.now()-encoderStarted;
  }
  finally{const cleanup=performance.now();for(const tensor of Object.values(inputs))tensor.dispose();profile.encoderInputDisposeMs=performance.now()-cleanup}
  const {encoded,encoded_len}=output;
  profile.encoderMs=performance.now()-encoderStarted;
  try{
   if(ortSample&&owner){
    const sample=ortSample,start=performance.now();let timer:ReturnType<typeof setTimeout>|undefined;
    try{
     const outcome=await Promise.race([owner.device.queue.onSubmittedWorkDone().then(()=>true),new Promise<false>(resolve=>{timer=setTimeout(()=>resolve(false),1500)})]);
     sample.queueStatus=outcome?'passed':'timeout';if(outcome)sample.queueDrainMs=performance.now()-start;
    }catch{sample.queueStatus='error'}finally{if(timer!==undefined)clearTimeout(timer);restoreProfiling()}
    profile.ortSample=sample;
   }
   profile.encoderOutputLocation=encoded.location==='cpu'?'cpu':encoded.location==='gpu-buffer'?'gpu-buffer':'other';
   if(encoded.type==='float32'||encoded.type==='float16')profile.encoderOutputBytes=encoded.dims.reduce((a,b)=>a*b,1)*(encoded.type==='float32'?4:2);
   checkDevice?.();
   const frames=Number(encoded_len.data[0]);
   profile.encodedFrames=frames;profile.encodedValues=encoded.dims.reduce((a,b)=>a*b,1);
   let tokens:GigaToken[]|undefined;
   if(resident){
    try{
     const trial=performance.now();
     tokens=await resident.run(encoded,frames,profile);
     profile.residentTrialMs=performance.now()-trial;
     if(comparisons<2){
      await cpuGraphs();
      const reference=emptyGigaCompute(backend,audio.length),start=performance.now();
      const expected=await runCpu(encoded,frames,reference);
      profile.referenceTrialMs=performance.now()-start;
      const equal=sameGigaTokens(tokens,expected);
      comparisons++;
      // Do not retain a slower architecture for an entire recording. The
      // second paired window avoids using cold shader compilation as evidence.
      const slower=comparisons===2&&gigaResidentSlower(profile.residentTrialMs,profile.referenceTrialMs);
      if(!equal||slower){
       residentFailure=equal?'slower':'token-mismatch';tokens=expected;
       Object.assign(profile,{frameCopyMs:reference.frameCopyMs,decoderMs:reference.decoderMs,jointMs:reference.jointMs,argmaxMs:reference.argmaxMs,decoderCalls:reference.decoderCalls,jointCalls:reference.jointCalls,logitValues:reference.logitValues});
       await resident.release();resident=undefined;
      }else if(comparisons===2){
       // Reference sessions are not used in the accepted resident route.
       const graphs=await cpuGraphs();cpu=undefined;
       try{await graphs.decoder.release()}finally{await graphs.joint.release()}
      }
     }
    }catch{
     await resident?.release();resident=undefined;residentFailure='execution';tokens=undefined;
    }
   }
   if(!tokens){
    Object.assign(profile,{frameCopyMs:0,decoderMs:0,jointMs:0,argmaxMs:0,decoderCalls:0,jointCalls:0,logitValues:0});
    tokens=await runCpu(encoded,frames,profile);
   }
   profile.rnntPath=resident?'gpu-resident':'cpu';
   if(residentFailure)profile.residentFallback=residentFailure;
  const formatStarted=performance.now(),segments=words(tokens,audio.length/16000);
  profile.formatMs=performance.now()-formatStarted;profile.workerMs=performance.now()-started;
  completedWindows++;return {segments,profile};
  }finally{const cleanup=performance.now();for(const tensor of Object.values(output))tensor.dispose();profile.encoderOutputDisposeMs=performance.now()-cleanup}
 };
 return {backend,run};
 }finally{cache?.close()}
}
