import {memoryEnabled,memoryWorkerCreated,memoryWorkerMessage,memoryMark} from './performance/memoryProfiler';
import {MAX_SECONDS,usesStreamedAudio,validateFile} from './audio';
import {PCM_SAMPLE_RATE,inspectDecodedPcm} from './audioValidation';
import workerSource from './ffmpegWorker.js?raw';
import rawMp3 from './rawMp3.js?raw';
import errorClassifier from './ffmpegErrorClassifier.js?raw';
import {FfmpegDecoderError,ffmpegFailure,safeExitCode,safeFfmpegDetails,validateFrameRecovery,type FfmpegDetails} from './decoderDiagnostics';
import {WorkerRetirement} from './performance/resourceLifecycle';

export const FFMPEG_CORE_ASSET='assets/ffmpeg-core-0.12.10.js';
export const FFMPEG_WASM_ASSET='assets/ffmpeg-core-0.12.10.wasm.gz.bin';
const MAX_SAMPLES=MAX_SECONDS*PCM_SAMPLE_RATE;
const DEADLINE_MS=10*60*1000;
export type FfmpegFrameRecovery={expectedSamples:number;estimateOnly?:boolean;onRecovered?:(diagnostic:FfmpegDetails,actualSamples?:number)=>void};
type Reply={kind:'pcm';buffer:ArrayBuffer;details?:unknown;errorLines?:unknown}|{kind:'error';code:string;status?:number;details?:unknown;errorLines?:unknown};
export function assetURL(name:string):string{
 const embedded=(globalThis as typeof globalThis&{__iscribeAssets?:Record<string,string>}).__iscribeAssets?.[name];
 return embedded??new URL(import.meta.env.DEV?'/'+name:name,document.baseURI).href;
}
type EmbeddedFfmpeg={core:Blob;wasm:Blob};
type FfmpegWorkerInput={coreURL:string;wasmURL:string}|{wasmBlob:Blob};
export function ffmpegWorkerAssets(source:string,embedded:EmbeddedFfmpeg|undefined=(globalThis as typeof globalThis&{__iscribeFfmpegEmbedded?:EmbeddedFfmpeg}).__iscribeFfmpegEmbedded):{script:Blob;input:FfmpegWorkerInput}{
 source+=';\n'+errorClassifier+';\n'+rawMp3;
 if(embedded){
  if(!(embedded.core instanceof Blob)||!(embedded.wasm instanceof Blob)||!embedded.core.size||!embedded.wasm.size)
   throw new FfmpegDecoderError('asset','open');
  // Same classic Worker source and structured-cloned Blob for both routes.
  // Never importScripts/fetch a page-owned blob:null URL from a file worker.
  return {script:new Blob([embedded.core,';\n',source],{type:'text/javascript'}),input:{wasmBlob:embedded.wasm}};
 }
 return {script:new Blob([source],{type:'text/javascript'}),input:{coreURL:assetURL(FFMPEG_CORE_ASSET),wasmURL:assetURL(FFMPEG_WASM_ASSET)}};
}
export function readFfmpegPcm(buffer:ArrayBuffer):Float32Array{
 if(buffer.byteLength===0||buffer.byteLength%4!==0||buffer.byteLength/4>MAX_SAMPLES)
  throw new Error('FFmpeg вернул пустой или слишком длинный PCM.');
 const pcm=new Float32Array(buffer);
 // No amplitude normalization, noise suppression or silent repair.
 return pcm;
}
export async function decodeFfmpegAudio(file:File,signal?:AbortSignal,recovery?:FfmpegFrameRecovery):Promise<Float32Array>{
 validateFile(file);signal?.throwIfAborted();
 if(usesStreamedAudio(file.size))throw new Error('FFmpeg: для этого файла требуется потоковый режим.');
 if(recovery&&(!Number.isSafeInteger(recovery.expectedSamples)||recovery.expectedSamples<1||recovery.expectedSamples>MAX_SAMPLES))
  throw new FfmpegDecoderError('recovery-rejected','decode');
 let recoveredDiagnostic:FfmpegDetails|undefined;
 const assets=ffmpegWorkerAssets(workerSource);
 const source=URL.createObjectURL(assets.script);
 let worker:Worker|undefined;
 const retirement=new WorkerRetirement();
 const terminate=()=>{const owned=worker;worker=undefined;retirement.terminate(owned)};
 try{
  worker=new Worker(source);
  memoryWorkerCreated(worker,'ffmpeg');
  const active=worker;
  const buffer=await new Promise<ArrayBuffer>((resolve,reject)=>{
   let settled=false;
   const finish=(error?:unknown,data?:ArrayBuffer)=>{
    if(settled)return;
    settled=true;clearTimeout(timer);signal?.removeEventListener('abort',abort);
    active.onmessage=null;active.onerror=null;active.onmessageerror=null;
    if(data)resolve(data);else reject(error??new Error('FFmpeg: неизвестная ошибка.'));
   };
   const abort=()=>finish(signal?.reason??new DOMException('Отменено','AbortError'));
   const timer=setTimeout(()=>finish(new FfmpegDecoderError('timeout','decode')),DEADLINE_MS);
   signal?.addEventListener('abort',abort,{once:true});
   if(signal?.aborted){abort();return;}
   active.onmessage=(event:MessageEvent<Reply>)=>{
    const reply=event.data;
    if(reply&&typeof reply==='object'&&'type' in reply&&reply.type==='iscribe:memory-sample'){memoryWorkerMessage(active,reply);return;}
    if(reply?.kind==='pcm'&&reply.buffer instanceof ArrayBuffer){
     memoryMark('ffmpeg-pcm-received',{pcmBytes:reply.buffer.byteLength});
     recoveredDiagnostic=safeFfmpegDetails(reply.details,reply.errorLines);
     finish(undefined,reply.buffer);return;
    }
    if(reply?.kind==='error'){finish(new FfmpegDecoderError(ffmpegFailure(reply.code),'decode',safeExitCode(reply.status),safeFfmpegDetails(reply.details,reply.errorLines)));return;}
    finish(new FfmpegDecoderError('runtime','decode'));
   };
   active.onerror=()=>finish(new FfmpegDecoderError('worker','decode'));
   active.onmessageerror=()=>finish(new FfmpegDecoderError('protocol','decode'));
   try{active.postMessage({file,...assets.input,maxSamples:MAX_SAMPLES,frameRecovery:recovery!==undefined,memoryProfile:memoryEnabled()});}
   catch(error){finish(error);}
  });
  // Release the WASM heap before PCM inspection / Whisper.
  terminate();
  signal?.throwIfAborted();
  const pcm=readFfmpegPcm(buffer);
  if(recovery)validateFrameRecovery(recovery.expectedSamples,pcm.length,recoveredDiagnostic,recovery.estimateOnly===true);
  await inspectDecodedPcm(pcm,{signal});
  if(recovery&&recoveredDiagnostic)recovery.onRecovered?.(recoveredDiagnostic,pcm.length);
  return pcm;
 }finally{try{terminate()}finally{URL.revokeObjectURL(source)}}
}
