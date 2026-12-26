import {receiveGiga} from './gigaMessages';
import {bindWhisperGpu} from './asrGpu';
import {MemoryWindow,heapBytes,type MemoryFields} from '../performance/memoryProfiler';
import {emptyGpuKernelSample,observeGpuKernel,type GpuKernelSample} from '../performance/gpuProfile';
import {retryBaseFetch,compressedWasmFetch,validatedModelFetch,observedWhisperHttpFetch,offlineModelFetch} from './runtimeFetch';
import {env,WhisperForConditionalGeneration,WhisperTimeStampLogitsProcessor} from '@huggingface/transformers';
import {emptyEngineMetrics,installWhisperTuning} from '../performance/engineTuning';
import {newDecoderTrace,type WhisperSeekPass} from '../performance/decoderTrace';
import type {SpeakerComputeObservation} from '../performance/computePolicy';
import {attachEmbeddingBatch,newSpeakerBatchStats,releaseSpeakerTensors} from '../performance/speakerBatch';
import {SileroPass} from './sileroVad';
import {Wav2VecAlignment} from './wav2vecAlignment';
import {ALIGNMENT_MAX_SAMPLES} from './forcedAlignment';
import {clampWasmRequest,localWasmThreadEnvironment,resolveWasmThreads} from '../performance/wasmThreads';
import {MAX_SPEAKER_SAMPLES,speakerReader} from './speakerStream';
import {preloadDiarizationModels,runSpeakerPass} from '@yourdevice/engine/worker';
import {clusteringBackend,measuredClustering} from './clusteringBackend';
import wasmUrl from '../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.asyncify.wasm?url';
import mjsUrl from '../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.asyncify.mjs?url';
// Runtime files are served with the app, not fetched from an unpinned CDN.
env.allowLocalModels=false;
env.fetch=validatedModelFetch(offlineModelFetch(env.fetch));
env.fetch=retryBaseFetch(observedWhisperHttpFetch(env.fetch,repo=>postMessage({type:'iscribe:model-http-request',repo})));
env.useWasmCache=import.meta.env.MODE!=='standalone';
if(import.meta.env.PROD&&import.meta.env.MODE!=='standalone')env.fetch=compressedWasmFetch(env.fetch,new URL(wasmUrl,import.meta.url).href);
env.experimental_useCrossOriginStorage=false;
// Optional profiling is installed before engine initialization. No per-kernel
// console logging, unbounded arrays or model data leave the worker.
const computeFlags=globalThis as typeof globalThis&{__iscribeSingleChunk?:boolean;__iscribeObserveAsrOptions?:(applied:boolean)=>void;__iscribeObserveAsrPipeline?:()=>void;__iscribeObserveEncoderOption?:()=>void;__iscribeEncoderGpuOutput?:boolean;__iscribeAttachEmbeddingBatch?:(runner:Parameters<typeof attachEmbeddingBatch>[0],processor:Parameters<typeof attachEmbeddingBatch>[1],model:Parameters<typeof attachEmbeddingBatch>[2])=>void;__iscribeReleaseSpeakerTensors?:typeof releaseSpeakerTensors};
computeFlags.__iscribeReleaseSpeakerTensors=releaseSpeakerTensors;
let speakerBatchStats:ReturnType<typeof newSpeakerBatchStats>|null=null;
let speakerBatchAttached=false,encoderOptionApplied=false,encoderGpuRequested=false;
let memoryEnabled=false;
let memoryWindow:MemoryWindow|null=null;
function memorySample(event:string,fields:MemoryFields={}){
 if(memoryEnabled)try{postMessage({type:'iscribe:memory-sample',event,atMs:Date.now(),workerHeapBytes:heapBytes(),...fields})}catch{/* optional */}
}
let gpuProfiling=false;
let gpuSample:{id:number;value:GpuKernelSample}|null=null;
let lastDecoderSnapshot=-Infinity;
let seekOnly=false;
function publishDecoderSnapshot(periodic=false,force=false){
 if(!gpuSample)return;
 const trace=gpuSample.value.engine?.decoderTrace;
 if(!trace)return;
 const calls=trace.calls.length;
 const now=performance.now();
 if(!force&&(periodic||calls>1)&&now-lastDecoderSnapshot<2000)return;
 trace.sampleOffsetMs=Math.max(0,now-trace.startedMs);
 lastDecoderSnapshot=now;
 postMessage({type:'iscribe:gpu-profile-progress',id:gpuSample.id,sample:gpuSample.value});
}
const seekHooks=globalThis as typeof globalThis&{__iscribeObserveWhisperSeek?:(...pass:WhisperSeekPass)=>void};
seekHooks.__iscribeObserveWhisperSeek=(...pass)=>{
 const trace=gpuSample?.value.engine?.decoderTrace;
 if(!trace)return;
 const passes=trace.seekPasses??=[];
 if(passes.length===128){passes.shift();trace.seekPassesDropped=(trace.seekPassesDropped??0)+1}
 passes.push(pass);
 if(pass[3]==='invalid-recovery')publishDecoderSnapshot(false,true);
};
let fastTimestamp=false;
computeFlags.__iscribeObserveAsrOptions=applied=>{
 const m=gpuSample?.value.engine;if(m&&applied)m.singleChunkApplied=(m.singleChunkApplied??0)+1;
};
computeFlags.__iscribeObserveAsrPipeline=()=>{const m=gpuSample?.value.engine;if(m)m.asrPipelineCalls=(m.asrPipelineCalls??0)+1};
computeFlags.__iscribeObserveEncoderOption=()=>{
 encoderOptionApplied=true;
 try{postMessage({type:'iscribe:encoder-option-applied'})}catch{/* optional evidence */}
};
function speakerComputeResult():SpeakerComputeObservation{
 const s=speakerBatchStats??newSpeakerBatchStats();
 return {requested:speakerBatchStats!==null,attached:speakerBatchAttached,...s,batchMs:Math.round(s.batchMs),singleMs:Math.round(s.singleMs)};
}
let lagTimer:ReturnType<typeof setInterval>|undefined;
function stopLagTimer(){if(lagTimer!==undefined){clearInterval(lagTimer);lagTimer=undefined}}
let tuningInstalled=false;
function ensureTuning(){
 if(tuningInstalled)return;
 try{installWhisperTuning(WhisperTimeStampLogitsProcessor,WhisperForConditionalGeneration,()=>seekOnly?null:gpuSample?.value.engine??null,()=>fastTimestamp,()=>((globalThis as typeof globalThis&{__iscribeEncoderGpuOutput?:boolean}).__iscribeEncoderGpuOutput===true),result=>memoryWindow?.observe(result),tensor=>memoryWindow?.observeEncoder(tensor),publishDecoderSnapshot);tuningInstalled=true}catch{/* Keep the original inference route if unsupported. */}
}
function enableGpuProfiling(){
 if(gpuProfiling)return;
 try{
  const gpu=env.backends.onnx.webgpu;
  if(!gpu)return;
  gpu.profiling={mode:'default',ondata:data=>{if(gpuSample)observeGpuKernel(gpuSample.value,data)}};
  gpuProfiling=true;
 }catch{/* Unsupported instrumentation must not prevent inference. */}
}
if(import.meta.env.VITE_GPU_PROFILE==='1')enableGpuProfiling();
const wasm=env.backends.onnx.wasm;
if(wasm){
 if(import.meta.env.MODE==='standalone'){
  // Use ORT's bundled loader in the classic Worker. A separate module import
  // from a blob:null URL can fail when the HTML is opened from disk.
  wasm.numThreads=1;
  wasm.wasmPaths={wasm:wasmUrl};
 }else{
  wasm.wasmPaths={wasm:wasmUrl,mjs:mjsUrl};
 }
}
// Both ASR and independent speaker hosts send this once before initializing
// models. Speaker backend/dtype remain pinned by the engine's q8/WASM patch.
let threadsConfigured=false;
let preloading=false;
const clusteringFlags=globalThis as typeof globalThis&{__iscribeClusterEmbeddings?:ReturnType<typeof measuredClustering>};
addEventListener('message',(event:MessageEvent<unknown>)=>{
 const data=event.data;
 if(data&&typeof data==='object'&&'type' in data){
  if(data.type==='iscribe:memory-enable'){
   if(!memoryEnabled){
    memoryEnabled=true;ensureTuning();memorySample('worker-sample',{wasmHeapBytes:null});
    const original=env.fetch;
    env.fetch=async(input,init)=>{
     const response=await original(input,init);
     try{
      const u=new URL(String(input));
      if(u.hostname==='huggingface.co'&&u.pathname.startsWith('/onnx-community/')&&u.pathname.includes('/resolve/')&&u.pathname.endsWith('.onnx')&&response.ok&&response.status===200&&(response.headers.get('content-encoding')??'identity')==='identity'){
       const raw=response.headers.get('content-length'),n=raw===null?null:Number(raw);
       memorySample('model-file-header',{bytes:n!==null&&Number.isSafeInteger(n)&&n>=0?n:null});
      }
     }catch{/* header telemetry only */}
     return response;
    };
   }
   return;
  }
  if(data.type==='iscribe:encoder-experiment'){
   if(!threadsConfigured){
    const flags=globalThis as typeof globalThis&{__iscribeEncoderGraphCapture?:boolean;__iscribeEncoderGpuOutput?:boolean};
    if('gpuOutput' in data&&data.gpuOutput===true){encoderGpuRequested=true;ensureTuning();if(tuningInstalled)flags.__iscribeEncoderGpuOutput=true}
    else flags.__iscribeEncoderGraphCapture=true;
   }
   return;
  }
  if(data.type==='iscribe:speaker-compute'&&!preloading){
   const stats=newSpeakerBatchStats();speakerBatchStats=stats;speakerBatchAttached=false;
   computeFlags.__iscribeAttachEmbeddingBatch=(runner,processor,model)=>{attachEmbeddingBatch(runner,processor,model,stats);speakerBatchAttached=true};
   return;
  }
  if(data.type==='iscribe:gpu-profile-enable'){enableGpuProfiling();return}
  if(data.type==='iscribe:gpu-power-preference'){
   if(!threadsConfigured&&'preference' in data&&(data.preference==='high-performance'||data.preference==='low-power'))try{
    const gpu=env.backends.onnx.webgpu;
    if(gpu){
     gpu.powerPreference=data.preference;
     bindWhisperGpu(data.preference,observation=>postMessage({type:'iscribe:gpu-binding',observation}));
    }
   }catch{/* Report missing binding rather than pretending the hint fixes the device. */
    postMessage({type:'iscribe:gpu-binding',observation:{preference:data.preference,physicalIdentity:'unconfirmed',binding:'none',state:'failed',reason:'gpu-session-failed'}});
   }
   return;
  }
  if(data.type==='iscribe:gpu-profile-begin'&&'id' in data&&typeof data.id==='number'){
   seekOnly='seekOnly' in data&&data.seekOnly===true;
   if(!seekOnly)ensureTuning();
   fastTimestamp='fastTimestamp' in data&&data.fastTimestamp===true;
   computeFlags.__iscribeSingleChunk='singleChunk' in data&&data.singleChunk===true;
   stopLagTimer();
   memoryWindow=memoryEnabled&&tuningInstalled?new MemoryWindow():null;
   lastDecoderSnapshot=-Infinity;
   const trace=newDecoderTrace();
   gpuSample={id:data.id,value:{...emptyGpuKernelSample(),...((tuningInstalled||seekOnly)?{engine:{...emptyEngineMetrics(),decoderTrace:trace,singleChunkRequested:computeFlags.__iscribeSingleChunk?1:0,singleChunkApplied:0,asrPipelineCalls:0,generateCalls:0,encoderGpuRequested:encoderGpuRequested?1:0,encoderGpuOptionApplied:encoderOptionApplied?1:0}}:{})}};
   if(tuningInstalled||seekOnly){
    publishDecoderSnapshot();
    let last=performance.now();
    lagTimer=setInterval(()=>{const now=performance.now();const lag=Math.max(0,now-last-250);last=now;trace.workerLagSamples++;trace.workerLagMaxMs=Math.max(trace.workerLagMaxMs??0,lag);publishDecoderSnapshot(true)},250);
   }
   return;
  }
  if(data.type==='iscribe:gpu-profile-end'&&'id' in data&&typeof data.id==='number'){
   const sample=gpuSample?.id===data.id?gpuSample.value:null;
   if(memoryEnabled&&gpuSample?.id===data.id)memorySample('decoder-window',memoryWindow?.report()??{calls:0,gpuTensorBytes:null,cpuTensorBytes:null});
   memoryWindow=null;stopLagTimer();gpuSample=null;seekOnly=false;fastTimestamp=false;computeFlags.__iscribeSingleChunk=false;
   postMessage({type:'iscribe:gpu-profile-result',id:data.id,sample});return;
  }
 }
 if(data&&typeof data==='object'&&'type' in data&&data.type==='iscribe:wasm-threads'){
  if(threadsConfigured||!wasm)return;
  threadsConfigured=true;
  const requested=clampWasmRequest('requested' in data?data.requested:undefined);
  const configured=resolveWasmThreads(requested,localWasmThreadEnvironment(import.meta.env.MODE==='standalone'));
  wasm.numThreads=configured;
  postMessage({type:'iscribe:wasm-thread-config',requested,configured});
  return;
 }
 if(import.meta.env.MODE==='standalone'&&wasm&&data&&typeof data==='object'&&
    'type' in data&&data.type==='iscribe:runtime-wasm'&&'binary' in data&&data.binary instanceof ArrayBuffer){
  wasm.wasmBinary=data.binary;
  memorySample('runtime-binary',{wasmBinaryBytes:data.binary.byteLength,wasmHeapBytes:null});
  return;
 }
 if(!data||typeof data!=='object'||!('type' in data)||(data.type!=='iscribe:preload'&&data.type!=='iscribe:speakers')||!('requestId' in data)||typeof data.requestId!=='string')return;
 const requestId=data.requestId;
 if(preloading){postMessage({type:'iscribe:preload-error',requestId,message:'Предварительная загрузка уже выполняется.'});return}
 preloading=true;
 const port='port' in data&&data.port instanceof MessagePort?data.port:null;
 const source=port&&'length' in data&&typeof data.length==='number'&&Number.isSafeInteger(data.length)&&data.length>0&&data.length<=MAX_SPEAKER_SAMPLES
  ?speakerReader(port,data.length)
  :'audio' in data&&data.audio instanceof Float32Array&&data.audio.length>0&&data.audio.length<=3600*16000?data.audio:null;
 // The pinned diarize.js patch awaits both subarray calls. Its upstream
 // declaration still only describes the synchronous Float32Array input.
 const stages:Partial<Record<'speech'|'embeddings'|'clustering'|'assembly',number>>={};
 let actualClustering:'rust-wasm'|'javascript'|'not-run'='not-run';
 const hooks=globalThis as typeof globalThis&{
  __iscribeSpeakerStage?:(stage:keyof typeof stages)=>void;
 };
 const requestedClustering=clusteringBackend('clustering' in data?data.clustering:undefined);
 async function diarizeWithClustering(audio:Float32Array){
  hooks.__iscribeSpeakerStage=stage=>{stages[stage]=performance.now()};
  clusteringFlags.__iscribeClusterEmbeddings=measuredClustering(requestedClustering,observation=>{
   actualClustering=observation.actual==='rust'?'rust-wasm':'javascript';
   postMessage({type:'iscribe:clustering-result',requestId,clustering:observation});
  });
  return runSpeakerPass(audio,(status,percent)=>postMessage({type:'iscribe:speaker-progress',requestId,status,percent}));
 }
 const task=data.type==='iscribe:speakers'
  ? (source
     ? diarizeWithClustering(source as Float32Array).then(turns=>{
      const elapsed=(start:keyof typeof stages,end:keyof typeof stages)=>stages[start]===undefined||stages[end]===undefined?null:stages[end]-stages[start];
      postMessage({type:'iscribe:speaker-stage-times',requestId,clusteringBackend:actualClustering,speechMs:elapsed('speech','embeddings'),embeddingsMs:elapsed('embeddings','clustering'),clusteringMs:elapsed('clustering','assembly')});
      const s=speakerBatchStats;
      if(s)memorySample('speaker-batch',{batchAttempts:s.attempts,batchAccepted:s.accepted,batchFallbacks:s.fallbacks,batchCalibrations:s.calibrations,batchSingleCalls:s.singleCalls,batchMs:Math.round(s.batchMs),batchSingleMs:Math.round(s.singleMs)});
      postMessage({type:'iscribe:speaker-compute-result',requestId,compute:speakerComputeResult()});
      postMessage({type:'iscribe:speaker-result',requestId,turns});
     })
     : Promise.reject(new Error('Некорректное аудио для диаризации.')))
  : preloadDiarizationModels(info=>{
  if(info.status==='ready'){
   if(info.model==='onnx-community/pyannote-segmentation-3.0')memorySample('speaker-segmentation-ready');
   if(info.model==='onnx-community/wespeaker-voxceleb-resnet34-LM')memorySample('speaker-embedding-ready');
  }
  postMessage({type:'iscribe:preload-progress',requestId,...info});
 });
 void task
  .then(()=>postMessage({type:'iscribe:preload-complete',requestId}))
  .catch((error:unknown)=>{
   if(data.type==='iscribe:speakers')postMessage({type:'iscribe:speaker-compute-result',requestId,compute:speakerComputeResult()});
   postMessage({type:'iscribe:preload-error',requestId,message:error instanceof Error?error.message:String(error)});
  })
  .finally(()=>{delete hooks.__iscribeSpeakerStage;delete clusteringFlags.__iscribeClusterEmbeddings;port?.close();preloading=false;speakerBatchStats=null;speakerBatchAttached=false;delete computeFlags.__iscribeAttachEmbeddingBatch});
});

// The VAD host uses a dedicated instance of this existing bundled Worker.
// No new worker asset or extra ONNX runtime version.
let vadPass:SileroPass|undefined,vadBusy=false,vadId:string|undefined;
addEventListener('message',(event:MessageEvent<unknown>)=>{
 const d=event.data;
 if(!d||typeof d!=='object'||!('type' in d)||!('requestId' in d)||typeof d.requestId!=='string')return;
 if(d.type!=='iscribe:vad-start'&&d.type!=='iscribe:vad-block')return;
 const requestId=d.requestId;
 if(vadBusy){postMessage({type:'iscribe:vad-error',requestId});return}
 vadBusy=true;
 void (async()=>{
  if(d.type==='iscribe:vad-start'){
   if(vadPass||vadId!==undefined||!('samples' in d)||typeof d.samples!=='number')throw new Error('Invalid VAD start');
   vadId=requestId;
   vadPass=await SileroPass.create(d.samples,async()=>{
    if(!wasm)throw new Error('Missing local WASM runtime');
    // Standalone receives the verified embedded binary from the parent.
    // Web production uses the existing compressed-runtime transport.
    if(import.meta.env.MODE!=='standalone'){
     const response=await env.fetch(new URL(wasmUrl,import.meta.url).href);
     if(!response.ok)throw new Error('Local WASM unavailable');
     wasm.wasmBinary=await response.arrayBuffer();
    }
   });
   postMessage({type:'iscribe:vad-ready',requestId});return;
  }
  if(!vadPass||vadId!==requestId||!('audio' in d)||!(d.audio instanceof Float32Array)||!('final' in d)||typeof d.final!=='boolean')throw new Error('Invalid VAD block');
  await vadPass.push(d.audio,()=>postMessage({type:'iscribe:vad-progress',requestId}));
  if(d.final){
   const report=await vadPass.finish();
   await vadPass.release();vadPass=undefined;
   postMessage({type:'iscribe:vad-result',requestId,report});
  }else postMessage({type:'iscribe:vad-next',requestId});
 })().catch(()=>{
  // Do not export arbitrary runtime errors or source content.
  postMessage({type:'iscribe:vad-error',requestId});
 }).finally(()=>{vadBusy=false});
});

// Dedicated instance of the same bundled Worker; one model and one slice at a time.
let alignPass:Wav2VecAlignment|undefined,alignBusy=false,alignId:string|undefined;
addEventListener('message',(event:MessageEvent<unknown>)=>{
 const d=event.data;
 if(!d||typeof d!=='object'||!('type' in d)||!('requestId' in d)||typeof d.requestId!=='string')return;
 if(d.type!=='iscribe:align-start'&&d.type!=='iscribe:align-segment'&&d.type!=='iscribe:align-finish')return;
 const requestId=d.requestId;
 if(alignBusy){postMessage({type:'iscribe:align-error',requestId});return}
 alignBusy=true;
 void (async()=>{
  if(d.type==='iscribe:align-start'){
   if(alignId!==undefined||!('language' in d)||(d.language!=='ru'&&d.language!=='en')||!wasm)throw new Error('Invalid alignment start');
   alignId=requestId;wasm.numThreads=1;wasm.proxy=false;
   alignPass=await Wav2VecAlignment.create(d.language,()=>postMessage({type:'iscribe:align-progress',requestId}));
   postMessage({type:'iscribe:align-ready',requestId});return;
  }
  if(!alignPass||alignId!==requestId)throw new Error('Invalid alignment session');
  if(d.type==='iscribe:align-finish'){
   await alignPass.release();alignPass=undefined;
   postMessage({type:'iscribe:align-finished',requestId});return;
  }
  if(!('audio' in d)||!(d.audio instanceof Float32Array)||d.audio.length>ALIGNMENT_MAX_SAMPLES||
   !('text' in d)||typeof d.text!=='string'||d.text.length>4096||!('startSample' in d)||typeof d.startSample!=='number'||
   !('index' in d)||typeof d.index!=='number'||!Number.isSafeInteger(d.index)||d.index<0)throw new Error('Invalid alignment slice');
  const words=await alignPass.align(d.audio,d.text,d.startSample);
  postMessage({type:'iscribe:align-result',requestId,index:d.index,words});
 })().catch(()=>postMessage({type:'iscribe:align-error',requestId})).finally(()=>{alignBusy=false});
});

import {loadGiga} from './gigaRuntime';
import {probeGigaGpu} from './gigaGpuProbe';
let giga:Awaited<ReturnType<typeof loadGiga>>|undefined;
receiveGiga(data=>{
 void (async()=>{
  if(data.type==='giga-init'||data.type==='giga-gpu-probe'){
   if(!wasm)throw new Error('WASM недоступен');
   if(import.meta.env.MODE!=='standalone'){
    const response=await env.fetch(new URL(wasmUrl,import.meta.url).href);
    if(!response.ok)throw new Error('WASM не загружен');
    wasm.wasmBinary=await response.arrayBuffer();
   }
   if(data.type==='giga-gpu-probe')return {segments:[],gpuProbe:await probeGigaGpu(data.high===true)};
   giga=await loadGiga(data.id,data.gpu,data.high,data.encoderPrecision,data.resident);
   return {segments:[],profile:undefined};
  }
  if(!giga)throw new Error('GigaAM не готова');
  return giga.run(data.audio,data.language,data.diagnostics===true);
 })().then(result=>postMessage({type:'giga-result',...result,backend:giga?.backend}),error=>postMessage({type:'giga-error',message:String(error)}));
});
