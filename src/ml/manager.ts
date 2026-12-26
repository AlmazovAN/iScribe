import {chooseGpu,gpuPowerPreference,type Choice,type GpuBindingObservation} from '../performance/gpuChoice';
import {removeGigaFiles,gigaInfo,isGiga,type GigaId} from './giga';
import {memoryEnabled,memoryMark,memoryWorkerCreated,memoryWorkerMessage} from '../performance/memoryProfiler';
import {gpuProfileRequested,readGpuKernelSample,type GpuKernelSample} from '../performance/gpuProfile';
import {emptyGigaGpuProbe,gigaGpuProbeRequested,readGigaGpuProbe,type GigaGpuProbeReport} from '../performance/gigaGpuProbe';
import {readGigaCompute,type GigaComputeObservation} from '../performance/gigaCompute';
import {gigaTrialOptions} from '../performance/gigaTrial';
import {timestampFastRequested} from '../performance/engineTuning';
import {computeTrialEnabled,readSpeakerCompute,supportsWhisperOptimizations} from '../performance/computePolicy';
import {readRenderMode} from '../performance/renderIsolation';
import {EngineClient,type CapabilityReport,type TranscriptSegment,type SpeakerTurn,type BackendId} from '@yourdevice/engine';
import EngineWorker from './worker?worker';
import {MAX_SPEAKER_SAMPLES,serveSpeakerSource,type SpeakerSource} from './speakerStream';
import {postSpeakerAudio} from './workerTransfer';
import {clusteringBackend,readClusteringObservation,type ClusteringBackend} from './clusteringBackend';
import {speakerStage,SpeakerPassMeter,type SpeakerPassObservation} from '../performance/speakerPerformance';
import type {ResourcePolicy} from '../performance/types';
import {allowsHighPerformanceGpu} from '../performance/resourcePolicy';
import {localWasmThreadEnvironment,resolveWasmThreads,validWasmConfiguration,type WasmThreadConfiguration} from '../performance/wasmThreads';
import {MAX_ASR_WINDOW_SAMPLES,withActivityWatchdog,WorkerStalledError} from './activityWatchdog';
import {gpuFailureReason} from './recoveryPolicy';
import {getModelCapabilities} from '../performance/modelCapabilities';
import {WorkerRetirement} from '../performance/resourceLifecycle';
import {VAD_BLOCK,VAD_MAX_SAMPLES} from './vad';
import {ALIGNMENT_CONTRACT,ALIGNMENT_MAX_SEGMENTS,ALIGNMENT_MAX_TOKENS,segmentCrop,type AlignmentLanguage,type AlignmentSegment,type AlignmentReport,type AlignmentRow,type WordSpan} from './forcedAlignment';
import {removeWhisperFiles,inspectWhisperCache,checkWhisperCache,recordWhisperCache,checkSpeakerCache,speakerRepos} from './cache';
declare const __iscribeWasmBinary:ArrayBuffer;
function createEngineWorker(retirement:WorkerRetirement):Worker{
 retirement.assertUsable();
 const worker=new EngineWorker();
 memoryWorkerCreated(worker,'engine');
 // This message arrives before the engine's init/preload message. Keep the
 // original buffer for replacement workers used by recovery and diarization.
 try{
  if(memoryEnabled()){
   worker.addEventListener('message',event=>memoryWorkerMessage(worker,event.data));
   worker.postMessage({type:'iscribe:memory-enable'});
  }
  if(import.meta.env.MODE==='standalone'){
   memoryMark('runtime-copy-requested',{wasmBinaryBytes:__iscribeWasmBinary.byteLength});
   worker.postMessage({type:'iscribe:runtime-wasm',binary:__iscribeWasmBinary});
  }
  return worker;
 }catch(error){retirement.terminate(worker);throw error}
}

// Tiny remains addressable only for existing jobs.
export type AsrModelId=WhisperId|GigaId;
export type WhisperId='whisper-tiny'|'whisper-base'|'whisper-small'|'whisper-large-v3';
export const repos:Record<WhisperId,string>={'whisper-base':'onnx-community/whisper-base','whisper-tiny':'onnx-community/whisper-tiny','whisper-small':'onnx-community/whisper-small','whisper-large-v3':'onnx-community/whisper-large-v3-ONNX'};
export type WhisperDownloadProgress={phase:'waiting'|'loading'|'initializing'|'checking'|'ready'|'error'|'cancelled';loadedBytes?:number;totalBytes?:number;httpRequests?:number;recovery?:boolean;cachedBefore?:boolean;cachedAfter?:boolean;message?:string};
type PreparedModel<Backend extends string=string>={cached:boolean;backend:Backend;httpRequests?:number;cachedBefore?:boolean};
export type EnginePhase='idle'|'initializing'|'ready'|'transcribing'|'recovering'|'preloading-speakers'|'diarizing'|'cancelled'|'error';
export type EngineLifecycle={phase:EnginePhase;model:AsrModelId|null;backend:BackendId|null;generation:number};
export const DEFAULT_MODEL_INIT_IDLE_MS=15*60*1000;
export const DEFAULT_SPEAKER_IDLE_MS=15*60*1000;
class GigaGpuInitTimeout extends WorkerStalledError{}
export class ModelManager{
 readonly initIdleMs:number;
 readonly speakerIdleMs:number;
 lifecycle:EngineLifecycle={phase:'idle',model:null,backend:null,generation:0};
 onLifecycleChange:(state:EngineLifecycle)=>void=()=>{};
 private phase(phase:EnginePhase,model:AsrModelId|null=this.active,backend:BackendId|null=this.capabilities?.active??null){
  this.lifecycle={phase,model,backend,generation:this.generation};
  memoryMark('engine-'+phase);
  this.onLifecycleChange({...this.lifecycle});
 }
 constructor(options:{initIdleMs?:number;speakerIdleMs?:number}={}){
  this.initIdleMs=options.initIdleMs??DEFAULT_MODEL_INIT_IDLE_MS;
  this.speakerIdleMs=options.speakerIdleMs??DEFAULT_SPEAKER_IDLE_MS;
 }
 private readonly retirement=new WorkerRetirement();
 get resourceBlocked():boolean{return this.retirement.blocked}
 private client:EngineClient|null=null;
 private asrWorker:Worker|null=null;
 readonly gpuProfilingEnabled=gpuProfileRequested();
 private computeDisabled=false;
 private gpuOptionApplied=false;
 private gpuInitFallbacks=0;
 get computeTrial(){return typeof location!=='undefined'&&computeTrialEnabled(location.hash,this.resourcePolicy?.effective,this.computeDisabled)}

 private readonly gigaTrial=gigaTrialOptions(typeof location==='undefined'?'':location.hash);
 private readonly encoderGpuOutput=typeof location!=='undefined'&&new URLSearchParams(location.hash.slice(1)).get('encoder-gpu')==='1';
 private readonly encoderCapture=typeof location!=='undefined'&&new URLSearchParams(location.hash.slice(1)).get('encoder-capture')==='1';
 lastGpuProfile:{sample:GpuKernelSample|null}|null=null;
 lastGigaCompute:GigaComputeObservation|undefined;
 lastGigaGpuProbe:GigaGpuProbeReport|undefined;
 private gigaGpuProbeAttempted=false;
 private gpuProfileId=0;
 private activeProfileId:number|null=null;
 lastDecoderSnapshot:GpuKernelSample|null=null;
 private gpuProfilePending:{id:number;finish:(sample:GpuKernelSample|null)=>void}|null=null;
 private readGpuProfile(id:number):Promise<GpuKernelSample|null>{
  const worker=this.asrWorker;
  if(!worker)return Promise.resolve(null);
  return new Promise(resolve=>{
   const finish=(sample:GpuKernelSample|null)=>{clearTimeout(timer);if(this.gpuProfilePending?.id===id)this.gpuProfilePending=null;resolve(sample)};
   const timer=setTimeout(()=>finish(null),300);
   this.gpuProfilePending={id,finish};
   try{worker.postMessage({type:'iscribe:gpu-profile-end',id})}catch{finish(null)}
  });
 }
 // Always clear references first and terminate the owned Worker even if
 // EngineClient disposal throws. Worker.terminate is idempotent.
 gigaGpu=true;
 private cancelGiga?:()=>void;
 private gigaRequest(worker:Worker,message:object,progress?:(loaded:number,total:number,requests:number)=>void){
  return new Promise<{segments:TranscriptSegment[];backend:'webgpu'|'wasm';profile?:unknown;gpuProbe?:unknown}>((resolve,reject)=>{
   const cleanup=()=>{
    worker.removeEventListener('message',receive);
    worker.removeEventListener('error',failed);
    this.cancelGiga=undefined;
   };
   const failed=()=>{cleanup();reject(Object.assign(new Error('Ошибка рабочего потока GigaAM'),{code:'worker-failed'}))};
   const receive=({data}:MessageEvent)=>{
    if(data?.type==='giga-progress')progress?.(data.loaded,data.total,data.requests);
    if(data?.type==='giga-error'){
     cleanup();
     const error=new Error(data.message);
     // Keep initialization, cache and download errors out of the window retry queue.
     reject(this.lifecycle.phase==='transcribing'&&this.active==='gigaam-v4-rnnt'
      ?Object.assign(error,{code:'transcribe-failed'}):error);
    }
    if(data?.type==='giga-result'){cleanup();resolve(data)}
   };
   this.cancelGiga=()=>{cleanup();reject(new Error('Операция отменена.'))};
   worker.addEventListener('error',failed);
   worker.addEventListener('message',receive);
   try{worker.postMessage(message)}catch{failed()}
  });
 }
 private async runGigaGpuProbe(generation:number,high:boolean,cached:boolean){
  this.gigaGpuProbeAttempted=true;
  const preference=high?'high-performance':'low-power';
  if(!cached){this.lastGigaGpuProbe=emptyGigaGpuProbe(preference,'cache-missing');return}
  if(this.resourcePolicy?.adaptiveBudget?.auxiliaryAllowed===false){this.lastGigaGpuProbe=emptyGigaGpuProbe(preference,'budget-blocked');return}
  let worker:Worker|undefined,timedOut=false;
  try{
   this.onProgress('Диагностика совместимости GigaAM / WebGPU…',null);
   worker=createEngineWorker(this.retirement);this.asrWorker=worker;
   const {gpuProbe}=await withActivityWatchdog(()=>this.gigaRequest(worker!,{type:'giga-gpu-probe',high}),{
    timeoutMs:120000,wallLimitMs:120000,pollMs:1000,onTimeout:()=>{timedOut=true;this.cancelGiga?.();this.retirement.terminate(worker)}
   });
   if(generation!==this.generation)throw new Error('Операция отменена.');
   this.lastGigaGpuProbe=readGigaGpuProbe(gpuProbe)??emptyGigaGpuProbe(preference,'error');
  }catch(error){
   if(generation!==this.generation||this.resourceBlocked)throw error;
   this.lastGigaGpuProbe=emptyGigaGpuProbe(preference,timedOut?'timeout':'error');
  }finally{
   try{this.retirement.terminate(worker)}finally{if(this.asrWorker===worker)this.asrWorker=null}
  }
 }
 private rejectGpuLoss:((error:Error)=>void)|null=null;
 gpuBinding:GpuBindingObservation|null=null;
 gpuFallback:{reason:string;probe:Choice|null;binding:GpuBindingObservation|null}|null=null;
 private gpuLostError(){return Object.assign(new Error('GPU device lost'),{code:'gpu-device-lost'})}
 private observeGpu(worker:Worker,generation:number){
  worker.addEventListener('message',(event:MessageEvent)=>{
   if(generation!==this.generation||worker!==this.asrWorker||event.data?.type!=='iscribe:gpu-binding')return;
   const observation=event.data.observation as GpuBindingObservation;
   if(!observation||observation.physicalIdentity!=='unconfirmed')return;
   this.gpuBinding=observation;
   if(observation.state==='lost')this.rejectGpuLoss?.(this.gpuLostError());
  });
 }
 private async withGpuLoss<T>(run:()=>Promise<T>):Promise<T>{
  if(this.capabilities?.active!=='webgpu')return run();
  if(this.gpuBinding?.state==='lost')throw this.gpuLostError();
  const loss=new Promise<never>((_,reject)=>{this.rejectGpuLoss=reject});
  try{return await Promise.race([run(),loss])}finally{this.rejectGpuLoss=null}
 }
 private disposeAsr(){
  this.cancelGiga?.();
  this.gpuProfilePending?.finish(null);this.lastGpuProfile=null;this.lastGigaCompute=undefined;
  const client=this.client,worker=this.asrWorker;
  this.client=null;this.asrWorker=null;this.active=null;this.capabilities=null;
  this.sessionWasmThreads=null;this.wasmThreadConfiguration=null;
  try{client?.dispose()}finally{this.retirement.terminate(worker)}
 }
 releaseIdle():boolean{
  if(this.busy||(!this.client&&!this.asrWorker))return false;
  ++this.generation;
  try{this.disposeAsr();return true}finally{this.phase(this.resourceBlocked?'error':'idle',null,null)}
 }
 private busy=false;
 private speakerWorker:Worker|null=null;
 lastSpeakerPass:SpeakerPassObservation|null=null;
 private rejectPreload:((error:Error)=>void)|null=null;
 onSpeakerProgress:(id:keyof typeof speakerRepos,status:string)=>void=()=>{};
 private generation=0;
 private preparingId:AsrModelId|null=null;
 // Observed initialization preference, not the actual execution provider.
 requestedBackend:'auto'|BackendId|'unknown'='unknown';
 // Policy is applied only before initialization or at a committed boundary.
 resourcePolicy:ResourcePolicy|null=null;
 gpuChoice:Choice|null=null;
 private sessionMax=false;
 needsGpuPolicyRefresh():boolean{
  const max=allowsHighPerformanceGpu(this.resourcePolicy);
  return this.active!==null&&getModelCapabilities(this.active)?.webgpu===true&&(this.refreshGpu||this.sessionMax!==max||this.gpuBinding?.state==='lost');
 }
 refreshGpu=false;
 forceSingleWasmThread=false;
 speakerComputeTrial=false;
 private sessionWasmThreads:number|null=null;
 wasmThreadConfiguration:WasmThreadConfiguration|null=null;
 get targetWasmThreads():number{
  return resolveWasmThreads(this.forceSingleWasmThread?1:this.resourcePolicy?.targetWasmThreads??1,localWasmThreadEnvironment(import.meta.env.MODE==='standalone'));
 }
 needsWasmThreadRefresh():boolean{
  return this.active!==null&&!isGiga(this.active)&&this.capabilities?.active==='wasm'&&this.sessionWasmThreads!==this.targetWasmThreads;
 }
 active:AsrModelId|null=null;
 capabilities:CapabilityReport|null=null;
 onWhisperProgress:(id:AsrModelId,progress:WhisperDownloadProgress)=>void=()=>{};
 onProgress:(text:string,percent:number|null)=>void=()=>{};
 async removeCachedModel(id:AsrModelId){
  if(this.busy||this.active===id&&!this.releaseIdle())throw new Error('Модель занята.');
  if(isGiga(id))await removeGigaFiles(id);
  else await removeWhisperFiles(repos[id]);
 }
 async cacheInfo(id:AsrModelId){return isGiga(id)?gigaInfo(id):inspectWhisperCache(repos[id])}
 async cached(id:AsrModelId){return isGiga(id)?(await gigaInfo(id)).cached:checkWhisperCache(repos[id])}
 async prepare(id:AsrModelId,options:{wasmOnly?:boolean;backend?:BackendId;recovery?:boolean;auxiliaryGpuPreference?:GPUPowerPreference}={}):Promise<PreparedModel>{
  // The optional GPU worker follows the primary's chosen preference; it
  // never benchmarks adapters or retries model initialization independently.
  if(options.auxiliaryGpuPreference)return this.prepareOnce(id,{...options,backend:'webgpu'});
  if(this.active!==id||this.needsGpuPolicyRefresh())this.gpuFallback=null;
  const before=this.generation;
  const canLow=()=>this.generation===before+1&&this.gpuChoice?.high===true&&!this.resourceBlocked&&!this.busy;
  const canRetry=()=>this.generation===before+1&&this.gpuOptionApplied&&!this.computeDisabled&&!this.resourceBlocked&&!this.busy;
  const fallback=async(reason:string)=>{
   this.gpuFallback={reason,probe:this.gpuChoice,binding:this.gpuBinding};
   if(reason==='gpu-init-timeout'||this.gpuBinding?.state==='lost')this.forceSingleWasmThread=true;
   return this.prepareOnce(id,{...options,wasmOnly:true});
  };
  const failedGpu=(error:unknown)=>this.gpuBinding?.state==='failed'||this.gpuBinding?.state==='lost'||Boolean(gpuFailureReason(error));
  const low=async()=>{
   this.gpuFallback={reason:'high-session-failed-low-power',probe:this.gpuChoice,binding:this.gpuBinding};
   const generation=this.generation;
   try{return await this.prepareOnce(id,{...options,lowGpu:true})}
   catch(error){
    if(options.backend!=='webgpu'&&this.generation===generation+1&&!this.resourceBlocked&&!this.busy&&failedGpu(error))return fallback('low-session-failed-wasm');
    throw error;
   }
  };
  let prepared:PreparedModel;
  try{prepared=await this.prepareOnce(id,options)}
  catch(error){
   if(canLow())return low();
   if(error instanceof GigaGpuInitTimeout&&this.generation===before+1&&!this.resourceBlocked&&!this.busy){
    return fallback('gpu-init-timeout');
   }
   if(!options.wasmOnly&&options.backend!=='wasm'&&options.backend!=='webgpu'&&this.generation===before+1&&!this.resourceBlocked&&!this.busy&&failedGpu(error))
    return fallback('gpu-init-failed-wasm');
   if(!canRetry()||this.lifecycle.phase!=='error')throw error;
   this.computeDisabled=true;this.gpuInitFallbacks++;
   memoryMark('compute-encoder-init-fallback');
   return this.prepareOnce(id,options);
  }
  if(prepared.backend!=='webgpu'&&canLow()&&!isGiga(id))return low();
  if(prepared.backend==='wasm'&&this.gpuBinding?.state==='session-ready'&&this.generation===before+1&&!this.resourceBlocked&&!this.busy)return fallback('gpu-provider-fallback-release');
  // An experimental GPU session may have made the engine select its WASM
  // fallback. Give the original provider ladder one bounded fresh attempt.
  if(prepared.backend!=='webgpu'&&canRetry()){
   this.computeDisabled=true;this.gpuInitFallbacks++;
   memoryMark('compute-encoder-init-fallback');
   this.disposeAsr();
   return this.prepareOnce(id,options);
  }
  return prepared;
 }
 private async prepareOnce(id:AsrModelId,options:{wasmOnly?:boolean;backend?:BackendId;recovery?:boolean;lowGpu?:boolean;auxiliaryGpuPreference?:GPUPowerPreference}={}):Promise<PreparedModel>{
  this.retirement.assertUsable();
  if(this.busy)throw new Error('Дождитесь текущей операции.');
  const required=options.wasmOnly?'wasm':isGiga(id)
   ?id==='gigaam-v4-rnnt'&&this.gigaGpu&&options.backend!=='wasm'?'webgpu':'wasm'
   :options.backend;
  const targetThreads=isGiga(id)?1:this.targetWasmThreads;
  const max=allowsHighPerformanceGpu(this.resourcePolicy);
  // Selecting the already active model must not dispose its ONNX session.
  if(!options.lowGpu&&this.gpuBinding?.state!=='lost'&&!this.refreshGpu&&this.sessionMax===max&&this.active===id&&(this.client||(isGiga(id)&&this.asrWorker))&&this.capabilities?.active&&(!required||this.capabilities.active===required)&&(this.capabilities.active!=='wasm'||this.sessionWasmThreads===targetThreads)){
   // Cache inspection is asynchronous. The active session may be cancelled or
   // replaced before it completes; never resurrect an old ready status.
   const generation=this.generation,client=this.client,backend=this.capabilities.active;
   const cached=await this.cached(id);
   if(generation!==this.generation||this.client!==client||this.active!==id)
    throw new Error('Операция отменена или модель изменена.');
   this.onWhisperProgress(id,{phase:'ready',cachedBefore:cached,cachedAfter:cached,httpRequests:0});
   return {cached,backend};
  }
  this.disposeAsr();this.gpuOptionApplied=false;
  this.busy=true;this.preparingId=id;const generation=++this.generation;
  this.requestedBackend=required??'auto';
  this.sessionWasmThreads=targetThreads;this.wasmThreadConfiguration={requested:targetThreads,configured:null};
  this.phase('initializing',id,null);
  let client:EngineClient|null=null;
  let cachedBefore=false,requests=0,loadedBytes=0,totalBytes=0;
  let initHeartbeat:(()=>void)|null=null,expired=false;
  const progress=(phase:WhisperDownloadProgress['phase'],message?:string,cachedAfter?:boolean)=>{
   if(generation!==this.generation)return;
   this.onWhisperProgress(id,{phase,cachedBefore,httpRequests:requests,recovery:options.recovery,
    loadedBytes:loadedBytes||undefined,totalBytes:totalBytes||undefined,message,cachedAfter});
  };
  try{
   this.sessionMax=max;
   this.gpuChoice=null;this.gpuBinding=null;
   {
    const refresh=this.refreshGpu;this.refreshGpu=false;
    if(max&&required!=='wasm'&&!options.auxiliaryGpuPreference)this.onProgress('Сравнение графических адаптеров…',null);
    const choice=required==='wasm'||required==='webnn'?{model:id,high:false,reason:required==='wasm'?'cpu':'webnn'}:
     options.auxiliaryGpuPreference?{model:id,high:options.auxiliaryGpuPreference==='high-performance',reason:'primary-preference'}:
     await chooseGpu(id,globalThis.navigator?.gpu,refresh,max&&!options.lowGpu);
    if(generation!==this.generation)throw new Error('Операция отменена.');
    this.gpuChoice=options.lowGpu?{...choice,reason:'high-session-failed-low-power'}:choice;
   }
   cachedBefore=await this.cached(id);
   if(generation!==this.generation)throw new Error('Операция отменена.');
   progress('initializing');
   this.onProgress(cachedBefore?'Инициализация модели из сохранённых файлов…':'Подготовка и проверка файлов модели…',null);
   if(isGiga(id)){
    if(id==='gigaam-v4-rnnt'&&required==='webgpu'&&!options.auxiliaryGpuPreference&&!options.recovery&&!this.gigaGpuProbeAttempted&&typeof location!=='undefined'&&gigaGpuProbeRequested(location.hash)){
     await this.runGigaGpuProbe(generation,this.gpuChoice?.high===true,cachedBefore);
     if(generation!==this.generation)throw new Error('Операция отменена.');
    }
    const worker=createEngineWorker(this.retirement);this.asrWorker=worker;this.observeGpu(worker,generation);
    let startingGpu=false;
    const {backend}=await withActivityWatchdog((heartbeat,beginStage)=>this.gigaRequest(worker,{type:'giga-init',id,gpu:required==='webgpu',high:this.gpuChoice?.high, ...(id==='gigaam-v4-rnnt'&&required==='webgpu'?{encoderPrecision:this.gigaTrial.encoder,resident:this.gigaTrial.resident}:{})},(n,total,count)=>{
     startingGpu=n===total&&required==='webgpu';
     if(startingGpu)beginStage(Math.min(this.initIdleMs,60000));
     else heartbeat();
     loadedBytes=n;totalBytes=total;requests=count;
     progress(n===total?'initializing':'loading');
     this.onProgress(n===total?'Инициализация GigaAM…':'Подготовка GigaAM…',100*n/total);
    }),{timeoutMs:this.initIdleMs,pollMs:1000,
     timeoutError:()=>startingGpu?new GigaGpuInitTimeout():new WorkerStalledError(),
     onTimeout:()=>{if(generation===this.generation)this.disposeAsr()}
    });
    const cached=await this.cached(id);
    if(generation!==this.generation)throw new Error('Операция отменена.');
    this.active=id;
    this.capabilities={active:backend,detected:{wasm:true,webnn:false,webgpu:backend==='webgpu'},isMobile:false,deviceMemoryGb:null};
    if(required==='webgpu'&&backend==='wasm')this.gpuFallback={reason:'gpu-init-failed-wasm',probe:this.gpuChoice,binding:this.gpuBinding};
    this.wasmThreadConfiguration={requested:1,configured:1};
    progress('ready',undefined,cached);this.phase('ready',id,backend);
    return {cached,backend,httpRequests:requests,cachedBefore};
   }
   client=new EngineClient(()=>{
    const worker=createEngineWorker(this.retirement);this.asrWorker=worker;this.observeGpu(worker,generation);
    worker.addEventListener('message',(event:MessageEvent<unknown>)=>{
     const d=event.data;
     if(generation!==this.generation||expired||!d||typeof d!=='object'||!('type' in d))return;
     if(d.type==='iscribe:encoder-option-applied'){this.gpuOptionApplied=true;return}
     if(d.type==='iscribe:gpu-profile-progress'){
      if('id' in d&&d.id===this.activeProfileId&&'sample' in d)this.lastDecoderSnapshot=readGpuKernelSample(d.sample);
      return;
     }
     if(d.type==='iscribe:gpu-profile-result'){
      const pending=this.gpuProfilePending;
      if(pending&&'id' in d&&d.id===pending.id)pending.finish(readGpuKernelSample('sample' in d?d.sample:null));
      return;
     }
     if(d.type==='iscribe:wasm-thread-config'){
      const verified=validWasmConfiguration(d,targetThreads);
      if(verified)this.wasmThreadConfiguration=verified;
      return;
     }
     if(d.type!=='iscribe:model-http-request'||!('repo' in d)||d.repo!==repos[id])return;
     requests++;
     initHeartbeat?.();
     progress('loading');
     this.onProgress('Чтение файлов модели (из кэша или сети)…',null);
    });
    // Worker FIFO: configuration precedes EngineClient.init. Optional call
    // also tolerates deterministic Worker test doubles without postMessage.
    const trialGpu=this.computeTrial&&supportsWhisperOptimizations(id)&&!this.encoderCapture&&required!=='wasm'&&(required==='webgpu'||typeof navigator!=='undefined'&&'gpu' in navigator);
    if(!this.computeDisabled&&!this.forceSingleWasmThread&&(this.encoderGpuOutput||this.encoderCapture||trialGpu))try{worker.postMessage?.({type:'iscribe:encoder-experiment',gpuOutput:this.encoderGpuOutput||trialGpu})}catch{/* Optional experiment; never combine both modes. */}
    if(this.gpuProfilingEnabled)try{worker.postMessage?.({type:'iscribe:gpu-profile-enable'})}catch{/* Optional telemetry. */}
    if(required!=='wasm'&&required!=='webnn')try{worker.postMessage?.({type:'iscribe:gpu-power-preference',preference:gpuPowerPreference(this.gpuChoice?.high)})}catch{/* Optional adapter hint. */}
    worker.postMessage?.({type:'iscribe:wasm-threads',requested:targetThreads});
    return worker;
   });
   this.client=client;
   // Engine download-progress measures model files processed, including cache hits.
   // It does NOT measure bytes transferred over the network.
   client.onDownloadProgress=info=>{
    if(generation!==this.generation||expired)return;
    initHeartbeat?.();
    loadedBytes=info.loadedBytes;totalBytes=info.totalBytes;
    progress(requests>0?'loading':'initializing');
   };
   const report=await withActivityWatchdog(heartbeat=>{
    initHeartbeat=heartbeat;
    return client!.init(id,required?{backendPreference:[required]}:{})
   },{
    timeoutMs:this.initIdleMs,
    pollMs:Math.min(1000,Math.max(5,this.initIdleMs/4)),
    onTimeout:()=>{expired=true;if(generation===this.generation)this.disposeAsr()}
   });
   if(generation!==this.generation)throw new Error('Операция отменена.');
   if(required&&report.active!==required)throw new Error('Запрошенный backend '+required.toUpperCase()+' недоступен.');
   if(!report.active)throw new Error('Вычислительный backend не инициализирован.');
   this.active=id;this.capabilities=report;
   if(report.active==='webgpu'&&this.gpuBinding===null)this.gpuBinding={preference:gpuPowerPreference(this.gpuChoice?.high),physicalIdentity:'unconfirmed',binding:'none',state:'unconfirmed',reason:'session-binding-unobserved'};
   if(report.active==='wasm'&&required!=='wasm')this.gpuFallback={reason:this.gpuBinding?.state==='failed'?'gpu-init-failed-wasm':'gpu-provider-not-selected',probe:this.gpuChoice,binding:this.gpuBinding};
   progress('checking');
   const cached=await recordWhisperCache(repos[id]);
   if(generation!==this.generation)throw new Error('Операция отменена.');
   memoryMark('model-download-progress-final',{loadedBytes,totalBytes});
   progress('ready',undefined,cached);
   this.phase('ready',id,report.active);
   return {cached,backend:report.active,httpRequests:requests,cachedBefore};
  }catch(error){
   progress('error',error instanceof Error?error.message:String(error));
   if(generation===this.generation){
    try{this.disposeAsr()}catch{/* Preserve the original initialization error. */}
    this.phase('error',id,null);
   }
   throw error;
  }finally{initHeartbeat=null;if(generation===this.generation){this.busy=false;this.preparingId=null}}
 }
 // A proactive performance recovery must not change provider, download a
 // missing model deliberately or run while an inference owns the session.
 async restartSlowWebGpu(id:AsrModelId):Promise<{cached:boolean,backend:'webgpu'}|null>{
  if(this.busy||this.active!==id||this.capabilities?.active!=='webgpu')return null;
  const generation=this.generation;
  if(!await this.cached(id))return null;
  if(generation!==this.generation||this.busy||this.active!==id||this.capabilities?.active!=='webgpu')return null;
  this.phase('recovering',id,null);
  this.disposeAsr();
  const prepared=await this.prepare(id,{backend:'webgpu'});
  if(prepared.backend!=='webgpu')throw new Error('WebGPU не восстановлен.');
  return {...prepared,backend:'webgpu'};
 }
 async recover(id:AsrModelId,wasmOnly:boolean,backendPreference?:'webgpu'):Promise<PreparedModel<BackendId>>{
  this.retirement.assertUsable();
  // A failed inference worker must be discarded; ONNX session and pending
  // requests in that worker are not safe to reuse on the next attempt.
  if(this.busy)throw new Error('Невозможно восстановить Worker во время другой операции.');
  this.phase('recovering',id,null);
  this.computeDisabled=true;
  this.disposeAsr();
  const prepared=await this.prepare(id,{wasmOnly,backend:backendPreference,recovery:true});
  const backend=prepared.backend;
  if(backend!=='webnn'&&backend!=='webgpu'&&backend!=='wasm')throw new Error('Неизвестный backend после восстановления.');
  return {...prepared,backend};
 }
 async speakersCached(){
  const [segmentation,embedding]=await Promise.all([checkSpeakerCache(speakerRepos.segmentation),checkSpeakerCache(speakerRepos.embedding)]);
  return {segmentation,embedding};
 }
 async preloadSpeakers(){
  this.retirement.assertUsable();
  if(this.busy)throw new Error('Дождитесь текущей операции.');
  this.disposeAsr();
  this.busy=true;const generation=++this.generation;
  this.phase('preloading-speakers',null,null);
  let createdWorker:Worker|null=null,stopped=false;
  const requestId='speakers-'+generation;
  try{
   const worker=createEngineWorker(this.retirement);createdWorker=worker;this.speakerWorker=worker;
   await withActivityWatchdog(heartbeat=>new Promise<void>((resolve,reject)=>{
    this.rejectPreload=reject;
    worker.addEventListener('error',()=>reject(new Error('Worker загрузки моделей говорящих завершился с ошибкой.')));
    worker.addEventListener('messageerror',()=>reject(new Error('Ошибка сообщения от Worker моделей говорящих.')));
    worker.addEventListener('message',(event:MessageEvent<unknown>)=>{
     const data=event.data;
     if(stopped||!data||typeof data!=='object'||!('requestId' in data)||data.requestId!==requestId||!('type' in data)||generation!==this.generation)return;
     if(data.type==='iscribe:preload-complete'){heartbeat();resolve();return}
     if(data.type==='iscribe:preload-error'&&'message' in data&&typeof data.message==='string'){reject(new Error(data.message));return}
     if(data.type==='iscribe:preload-progress'&&'model' in data&&typeof data.model==='string'&&'status' in data&&typeof data.status==='string'){
      heartbeat();
      const id=data.model===speakerRepos.segmentation?'segmentation':data.model===speakerRepos.embedding?'embedding':null;if(!id)return;
      const mb='loaded' in data&&typeof data.loaded==='number'?` · ${(data.loaded/1024/1024).toFixed(1)} МБ`:'';
      const label=id==='segmentation'?'Pyannote':'WeSpeaker';const stage=data.status==='ready'?'Инициализирована':data.status==='initiate'?'Подготовка':'Загрузка'+mb;
      this.onSpeakerProgress(id,stage);this.onProgress(`${label}: ${stage}`,null);
     }
    });
    worker.postMessage({type:'iscribe:wasm-threads',requested:this.targetWasmThreads});
    worker.postMessage({type:'iscribe:preload',requestId});
   }),{timeoutMs:this.speakerIdleMs,pollMs:Math.min(1000,Math.max(5,this.speakerIdleMs/4)),onTimeout:()=>{stopped=true;this.retirement.terminate(createdWorker);this.rejectPreload?.(new WorkerStalledError())}});
   if(generation!==this.generation)throw new Error('Операция отменена.');
   const cached=await this.speakersCached();
   if(!cached.segmentation||!cached.embedding)throw new Error('Не подтверждён полный кеш обеих моделей говорящих. Повторите загрузку; проверьте свободное место браузера.');
   this.phase('idle',null,null);
   return cached;
  }catch(error){if(generation===this.generation)this.phase('error',null,null);throw error}
  finally{
   stopped=true;try{this.retirement.terminate(createdWorker)}finally{
    if(this.speakerWorker===createdWorker){this.speakerWorker=null;this.rejectPreload=null}
    if(generation===this.generation){this.busy=false;if(this.resourceBlocked)this.phase('error',null,null)}
   }
  }
 }
 async transcribe(audio:Float32Array,diarize:boolean,onPartial:(segments:TranscriptSegment[])=>void,language:'ru'|'en'='ru'):Promise<TranscriptSegment[]>{
  this.retirement.assertUsable();
  if(this.busy)throw new Error('Дождитесь текущей операции.');
  if(!this.active||(!this.client&&!this.asrWorker))throw new Error('Сначала скачайте и выберите модель.');
  // An unintended whole-recording transfer would duplicate tens/hundreds
  // of MB in Worker memory. Send exactly one <=30 s Float32 PCM window.
  if(!Number.isInteger(audio.length)||audio.length===0||audio.length>MAX_ASR_WINDOW_SAMPLES)
   throw new Error('Некорректный размер окна ASR. Передавайте не более 30 секунд аудио.');
  this.busy=true;const generation=this.generation;
  this.phase('transcribing');
  this.lastGpuProfile=null;
  this.lastGigaCompute=undefined;
  this.lastDecoderSnapshot=null;
  if(isGiga(this.active)){
   try{
    const {segments,profile}=await this.withGpuLoss(()=>this.gigaRequest(this.asrWorker!,{type:'giga-run',audio,language}));
    if(generation!==this.generation)throw new Error('Операция отменена.');
    this.lastGigaCompute=readGigaCompute(profile);
    this.phase('ready');return segments;
   }catch(error){if(generation===this.generation)this.phase('error');throw this.gpuBinding?.state==='lost'?this.gpuLostError():error}
   finally{if(generation===this.generation)this.busy=false}
  }
  const fastTimestamp=timestampFastRequested(typeof location==='undefined'?'':location.hash,this.active,this.capabilities?.active??null,this.resourcePolicy?.effective,this.forceSingleWasmThread);
  const detailedProfile=this.resourcePolicy?.effective==='max'||fastTimestamp||this.gpuProfilingEnabled||this.encoderGpuOutput||this.encoderCapture||memoryEnabled();
  const profileId=detailedProfile||this.capabilities?.active==='webgpu'||this.capabilities?.active==='wasm'?++this.gpuProfileId:null;
  this.activeProfileId=profileId;
  const doc=typeof document==='undefined'?null:document;
  const visibility=()=>doc?.visibilityState??'unavailable';
  const visibilityStart=visibility(),visibilityChanges:{atMs:number;state:string}[]=[];
  let visibilityDropped=0;
  const onVisibility=()=>{if(visibilityChanges.length<64)visibilityChanges.push({atMs:performance.timeOrigin+performance.now(),state:visibility()});else visibilityDropped++};
  const renderStart=readRenderMode(doc);
  if(profileId!==null)doc?.addEventListener('visibilitychange',onVisibility);
  try{
   if(profileId!==null)try{this.asrWorker?.postMessage({type:'iscribe:gpu-profile-begin',id:profileId,seekOnly:!detailedProfile,fastTimestamp,singleChunk:this.computeTrial&&!this.forceSingleWasmThread&&supportsWhisperOptimizations(this.active)&&this.capabilities?.active==='webgpu'&&this.resourcePolicy?.effective==='max'})}catch{/* Optional telemetry. */}
   this.onProgress(language==='ru'?'Распознавание русской речи…':'Распознавание английской речи…',null);
   const result=await this.withGpuLoss(()=>this.client!.transcribe(audio,{language,task:'transcribe',diarize},{onDiarizationProgress:(processed,total)=>{if(generation===this.generation)this.onProgress(`Разделение говорящих (WASM): ${processed} / ${total}`,total?processed/total*100:null)},onPartial:(segments,processed,total)=>{if(generation!==this.generation)return;onPartial(segments);this.onProgress(`Распознано ${processed.toFixed(0)} / ${total.toFixed(0)} с`,total?processed/total*100:null)}}));
   if(generation!==this.generation)throw new Error('Операция отменена.');
   if(profileId!==null){
    const sample=await this.readGpuProfile(profileId);
    if(generation!==this.generation)throw new Error('Операция отменена.');
    if(sample?.engine?.decoderTrace)sample.engine.decoderTrace.host={generation,visibilityStart,visibilityEnd:visibility(),visibilityChanges,visibilityDropped,renderStart,renderEnd:readRenderMode(doc),renderChanges:[],renderDropped:0};
    if(sample?.engine&&this.gpuInitFallbacks){sample.engine.encoderGpuInitFallbacks=this.gpuInitFallbacks;this.gpuInitFallbacks=0}
    this.lastGpuProfile={sample};
   }
   this.phase('ready');
   return result;
  }catch(error){
   if(profileId!==null&&generation===this.generation)try{this.asrWorker?.postMessage({type:'iscribe:gpu-profile-end',id:profileId})}catch{/* Worker retirement also stops instrumentation. */}
   if(generation===this.generation)this.phase('error');throw this.gpuBinding?.state==='lost'?this.gpuLostError():error
  }
  finally{if(this.activeProfileId===profileId)this.activeProfileId=null;if(profileId!==null)doc?.removeEventListener('visibilitychange',onVisibility);if(generation===this.generation)this.busy=false}
 }
 // Experimental full-PCM pass. Reuse the auxiliary Worker ownership and
 // cancellation path; never overlap VAD with an initialized Whisper session.
 async detectSpeech(audio:Float32Array,signal:AbortSignal):Promise<unknown>{
  this.retirement.assertUsable();signal.throwIfAborted();
  if(this.busy||!Number.isSafeInteger(audio.length)||audio.length<1||audio.length>VAD_MAX_SAMPLES)throw new Error('VAD unavailable');
  this.disposeAsr();this.busy=true;const generation=++this.generation;
  this.phase('initializing',null,null);
  let worker:Worker|null=null,accepting=true;
  const requestId='vad-'+generation;
  try{
   worker=createEngineWorker(this.retirement);this.speakerWorker=worker;
   const owned=worker;
   const result=await withActivityWatchdog(heartbeat=>new Promise<unknown>((resolve,reject)=>{
    this.rejectPreload=reject;
    let offset=0,awaiting:'ready'|'next'|'result'='ready';
    const sendBlock=()=>{
     signal.throwIfAborted();
     const block=audio.slice(offset,offset+VAD_BLOCK);
     offset+=block.length;const final=offset===audio.length;
     awaiting=final?'result':'next';
     owned.postMessage({type:'iscribe:vad-block',requestId,audio:block,final},[block.buffer]);
    };
    owned.addEventListener('error',()=>reject(new Error('VAD Worker unavailable')));
    owned.addEventListener('messageerror',()=>reject(new Error('VAD Worker protocol')));
    owned.addEventListener('message',(event:MessageEvent<unknown>)=>{
     const d=event.data;
     if(!accepting||generation!==this.generation||signal.aborted||!d||typeof d!=='object'||!('requestId' in d)||d.requestId!==requestId||!('type' in d))return;
     try{
      if(d.type==='iscribe:vad-progress'){heartbeat();return}
      if(d.type==='iscribe:vad-error')throw new Error('VAD inference unavailable');
      if(d.type==='iscribe:vad-ready'&&awaiting==='ready'||d.type==='iscribe:vad-next'&&awaiting==='next'){heartbeat();sendBlock();return}
      if(d.type==='iscribe:vad-result'&&awaiting==='result'&&'report' in d){accepting=false;heartbeat();resolve(d.report);return}
      throw new Error('VAD Worker protocol');
     }catch(error){accepting=false;reject(error)}
    });
    owned.postMessage({type:'iscribe:vad-start',requestId,samples:audio.length});
   }),{signal,timeoutMs:this.initIdleMs,pollMs:Math.min(1000,Math.max(5,this.initIdleMs/4)),onTimeout:()=>{accepting=false;this.retirement.terminate(owned)}});
   signal.throwIfAborted();if(generation!==this.generation)throw new Error('Отменено.');
   this.phase('idle',null,null);return result;
  }finally{
   accepting=false;
   try{this.retirement.terminate(worker)}finally{
    if(this.speakerWorker===worker){this.speakerWorker=null;this.rejectPreload=null}
    if(generation===this.generation){this.busy=false;this.phase(this.resourceBlocked?'error':'idle',null,null)}
   }
  }
 }
 // Experimental word-timing pass. One auxiliary Worker, one PCM slice,
 // and one outstanding request; never run concurrently with Whisper.
 async alignSpeech(audio:Float32Array,segments:readonly AlignmentSegment[],language:AlignmentLanguage,signal:AbortSignal):Promise<AlignmentReport>{
  this.retirement.assertUsable();signal.throwIfAborted();
  if(this.busy||!(audio instanceof Float32Array)||!audio.length||audio.length>3600*16000||segments.length>ALIGNMENT_MAX_SEGMENTS)throw new Error('Alignment unavailable');
  const rows:AlignmentRow[]=[];
  const report=():AlignmentReport=>({revision:1,contract:ALIGNMENT_CONTRACT,language,samples:audio.length,segmentCount:segments.length,rows});
  const crops=segments.map(s=>s.text.length<=4096?segmentCrop(s,audio.length):null);
  if(!crops.some(Boolean))return report();
  this.disposeAsr();this.busy=true;const generation=++this.generation;
  this.phase('initializing',null,null);
  let worker:Worker|null=null,accepting=true;
  const requestId='align-'+generation;
  try{
   worker=createEngineWorker(this.retirement);this.speakerWorker=worker;
   const owned=worker;
   const result=await withActivityWatchdog((heartbeat,beginStage)=>new Promise<AlignmentReport>((resolve,reject)=>{
    this.rejectPreload=reject;
    let index=0,awaiting:'ready'|'segment'|'finish'='ready',current=-1,processedSamples=0,wordCount=0;
    const finish=()=>{awaiting='finish';owned.postMessage({type:'iscribe:align-finish',requestId})};
    const send=()=>{
     signal.throwIfAborted();
     while(index<crops.length){
      const i=index++,crop=crops[i];
      if(!crop)continue;
      if(processedSamples+crop.end-crop.start>audio.length*2||wordCount>=50000){finish();return}
      const block=audio.slice(crop.start,crop.end);processedSamples+=block.length;
      awaiting='segment';current=i;
      owned.postMessage({type:'iscribe:align-segment',requestId,index:i,startSample:crop.start,text:segments[i].text,audio:block},[block.buffer]);return;
     }
     finish();
    };
    owned.addEventListener('error',()=>{accepting=false;reject(new Error('Alignment Worker unavailable'))});
    owned.addEventListener('messageerror',()=>{accepting=false;reject(new Error('Alignment Worker protocol'))});
    owned.addEventListener('message',(event:MessageEvent<unknown>)=>{
     const d=event.data;
     if(!accepting||generation!==this.generation||signal.aborted||!d||typeof d!=='object'||!('requestId' in d)||d.requestId!==requestId||!('type' in d))return;
     try{
      if(d.type==='iscribe:align-progress'&&awaiting==='ready'){heartbeat();return}
      if(d.type==='iscribe:align-error')throw new Error('Alignment inference unavailable');
      if(d.type==='iscribe:align-ready'&&awaiting==='ready'){beginStage(5*60*1000);send();return}
      if(d.type==='iscribe:align-result'&&awaiting==='segment'&&'index' in d&&d.index===current&&'words' in d){
       if(d.words!==null){
        if(!Array.isArray(d.words)||!d.words.length||d.words.length>ALIGNMENT_MAX_TOKENS||wordCount+d.words.length>50512)throw new Error('Invalid alignment result');
        rows.push({index:current,words:d.words as WordSpan[]});wordCount+=d.words.length;
       }
       heartbeat();this.onProgress('Уточнение таймкодов: '+(current+1)+' / '+segments.length,(current+1)/segments.length*100);
       send();return;
      }
      if(d.type==='iscribe:align-finished'&&awaiting==='finish'){accepting=false;heartbeat();resolve(report());return}
      throw new Error('Alignment Worker protocol');
     }catch(error){accepting=false;reject(error)}
    });
    owned.postMessage({type:'iscribe:align-start',requestId,language});
   }),{signal,timeoutMs:this.initIdleMs,pollMs:Math.min(1000,Math.max(5,this.initIdleMs/4)),onTimeout:()=>{accepting=false;this.retirement.terminate(owned)}});
   signal.throwIfAborted();if(generation!==this.generation)throw new Error('Отменено.');
   return result;
  }finally{
   accepting=false;
   try{this.retirement.terminate(worker)}finally{
    if(this.speakerWorker===worker){this.speakerWorker=null;this.rejectPreload=null}
    if(generation===this.generation){this.busy=false;this.phase(this.resourceBlocked?'error':'idle',null,null)}
   }
  }
 }
 async diarize(audio:Float32Array|SpeakerSource,clustering:ClusteringBackend='js'):Promise<SpeakerTurn[]>{
  this.retirement.assertUsable();
  if(this.busy)throw new Error('Дождитесь текущей операции.');
  this.lastSpeakerPass=null;
  if(!Number.isSafeInteger(audio.length)||audio.length<1||audio.length>(audio instanceof Float32Array?3600*16000:MAX_SPEAKER_SAMPLES))throw new Error('Длительность превышает лимит разделения говорящих. Текст сохранён.');
  let closeStream:(()=>void)|undefined;
  this.disposeAsr();
  const trial=this.speakerComputeTrial&&this.forceSingleWasmThread;
  const requested=trial?resolveWasmThreads(2,localWasmThreadEnvironment(import.meta.env.MODE==='standalone')):this.targetWasmThreads,meter=new SpeakerPassMeter(requested,audio.length,performance.now());
  this.lastSpeakerPass=meter.observation;
  this.busy=true;const generation=++this.generation;
  this.phase('diarizing',null,null);
  let worker:Worker|null=null,stopped=false;
  let lastMemorySpeakerStage:string|null=null;
  try{
   worker=createEngineWorker(this.retirement);this.speakerWorker=worker;const requestId='speakers-'+generation;
   const turns=await withActivityWatchdog(heartbeat=>new Promise<SpeakerTurn[]>((resolve,reject)=>{
    this.rejectPreload=reject;
    worker!.addEventListener('error',()=>reject(Object.assign(new Error('Worker диаризации завершился с ошибкой. Текст сохранён.'),{code:'worker-failed'})));
    worker!.addEventListener('messageerror',()=>reject(Object.assign(new Error('Ошибка сообщения Worker диаризации.'),{code:'worker-failed'})));
    worker!.addEventListener('message',(event:MessageEvent<unknown>)=>{
     const d=event.data;if(stopped||!d||typeof d!=='object'||!('type' in d)||generation!==this.generation)return;
     if(d.type==='iscribe:wasm-thread-config'){
      const verified=validWasmConfiguration(d,requested);if(verified)meter.observation.threads=verified;return;
     }
     if(!('requestId' in d)||d.requestId!==requestId)return;
     if(d.type==='iscribe:clustering-result'&&'clustering' in d){const observation=readClusteringObservation(d.clustering);if(observation&&observation.requested===clusteringBackend(clustering))meter.observation.clustering=observation;return}
     if(d.type==='iscribe:speaker-stage-times'){meter.recordStages(d);return}
     if(d.type==='iscribe:speaker-compute-result'&&'compute' in d){const compute=readSpeakerCompute(d.compute);if(compute)meter.observation.compute=compute;return}
     if(d.type==='iscribe:speaker-progress'&&'status' in d&&typeof d.status==='string'){
      heartbeat();meter.progress(d.status,performance.now());
      const stage=speakerStage(d.status);if(stage&&stage!==lastMemorySpeakerStage){lastMemorySpeakerStage=stage;memoryMark('speaker-'+stage)}
      this.onProgress(d.status,'percent' in d&&typeof d.percent==='number'&&Number.isFinite(d.percent)?d.percent:null);
     }
     if(d.type==='iscribe:preload-error'&&'message' in d&&typeof d.message==='string')reject(new Error(d.message));
     if(d.type==='iscribe:speaker-result'&&'turns' in d){
      if(!Array.isArray(d.turns)||d.turns.length>100000){reject(new Error('Некорректный список интервалов диаризации.'));return}
      // Do not discard 96 valid turns because one result is malformed.
      // The pure alignment stage ignores invalid intervals and counts them
      // in the numeric diagnostic report; it never assigns from bad data.
      heartbeat();resolve(d.turns as SpeakerTurn[]);
     }
    });
    worker!.postMessage({type:'iscribe:wasm-threads',requested});
    if(!(audio instanceof Float32Array)){
     // The engine requests one slice at a time. Batch runners require synchronous PCM.
     const channel=new MessageChannel();
     closeStream=serveSpeakerSource(channel.port1,audio,reject);
     worker!.postMessage({type:'iscribe:speakers',requestId,clustering,length:audio.length,port:channel.port2},[channel.port2]);
     return;
    }
    if(trial)worker!.postMessage({type:'iscribe:speaker-compute'});
    memoryMark('speaker-input',{pcmBytes:audio.byteLength});
   meter.observation.transfer=postSpeakerAudio(worker!,{type:'iscribe:speakers',requestId,audio,...(clusteringBackend(clustering)==='rust'?{clustering:'rust' as const}:{})});
   }),{timeoutMs:this.speakerIdleMs,pollMs:Math.min(1000,Math.max(5,this.speakerIdleMs/4)),onTimeout:()=>{stopped=true;this.retirement.terminate(worker);this.rejectPreload?.(new WorkerStalledError())}});
   if(generation!==this.generation)throw new Error('Операция отменена.');
   meter.finish(true,performance.now());this.phase('idle',null,null);
   return turns;
  }catch(error){meter.finish(false,performance.now());if(generation===this.generation)this.phase('error',null,null);throw error}
  finally{stopped=true;closeStream?.();try{this.retirement.terminate(worker)}finally{if(this.speakerWorker===worker){this.speakerWorker=null;this.rejectPreload=null}if(generation===this.generation){this.busy=false;if(this.resourceBlocked)this.phase('error',null,null)}}}
 }
 cancel(){
  if(this.preparingId)this.onWhisperProgress(this.preparingId,{phase:'cancelled'});this.preparingId=null;++this.generation;
  this.rejectPreload?.(new Error('Операция отменена.'));this.rejectPreload=null;
  const speaker=this.speakerWorker;this.speakerWorker=null;
  try{this.retirement.terminate(speaker)}catch{/* Failure is latched; cancellation must settle. */}
  finally{
   try{this.disposeAsr()}catch{/* Termination failure is latched; do not throw from UI cancellation. */}
   finally{this.busy=false;this.phase(this.resourceBlocked?'error':'cancelled',null,null)}
  }
 }
}
