import {getModelCapabilities} from './performance/modelCapabilities';
import {enhance,type Enhancement} from './enhance';
import {runGigaPool,isGpuLane,type GigaLane,type GigaPool} from './gigaPool';
import {capGigaLaneBudget,gigaEncoderContract} from './performance/gigaTrial';
import {asrComputeLane,observeAsrCompute} from './performance/asrCompute';
import {recoverAsrQueue,partialTranscript,type QueueHost} from './asrQueue';
import {memoryMark,setMemoryLogging} from './performance/memoryProfiler';
import {comparisonText,type BackendComparison,type ComparedBackend} from './performance/backendComparison';
import {mergeGpuProfile} from './performance/gpuProfile';
import {decoderHealth,DecoderStabilityGuard} from './performance/decoderStability';
import type {TranscriptSegment} from '@yourdevice/engine';
import {StreamReadQueue} from './streamReadQueue';
import {validateFile} from './audio';
import {chooseAudioDecoder,providerForDecoder,openSelectedStream} from './audioDecoderProvider';
import {resolveJobDecoder,canRecoverFfmpegFrame,frameRecoveryExpectedSamples,ffmpegFailureFields,type DecoderIdentity,type AudioDecoderKind} from './decoderDiagnostics';
import type {FfmpegFrameRecovery} from './ffmpegDecoder';
import type {StreamedAudio} from './streamedAudio';
import {audioDuration,recordingDate,validRecordingDate} from './audioMetadata';
import {inspectDecodedPcm,AudioValidationError,type AudioInspectionReport} from './audioValidation';
import {JobStore} from './jobStore';
import {observePipeline} from './pipelineObservability';
import {orderQueue,validQueueOrder,nextQueueOrder,queuePriority,type QueuePriority} from './queueManager';
import {inspectFinal,sameFinalOutput,safeExportVariant,unverifiedReadback,FinalQualityError,type FinalQualityReport} from './finalQuality';
import {createJob,audioWindows,absoluteSegments,recoverJob,type Job,type JobParams} from './jobs';
import {createFailureDiagnostic,consumePageExit} from './jobDiagnostics';
import {appendTrace,pcmValidationFields,combinedDiagnostics,diagnosticReport,type RecordingReport,downloadDiagnosticJson,MAX_TRACE_EVENTS,traceBackend,traceErrorKind,traceHeapBytes,type StreamStage,type TraceCode,type TracePhase,type TraceEvent} from './jobTrace';
import {checkpointProgress,checkpointLabel,currentWindowLabel,type AudioWindow,type CheckpointProgress} from './recognitionProgress';
import {PipelineOrchestrator} from './pipelineOrchestrator';
import {CheckpointManager,sourceFingerprint,decoderProfile,CheckpointIntegrityError,ARTIFACT_CONTRACT} from './checkpointManager';
import {isRetryableAsrError,gpuFailureReason,MAX_ASR_WINDOW_ATTEMPTS,shouldRetryAsrWindow,preferWasmAfterFailure,isRetryableFullDecodeError,isRetryableStreamError,advanceStreamRecovery,STREAM_SUBWINDOW_SAMPLES,DEFAULT_STREAM_ROTATE_WINDOWS} from './ml/recoveryPolicy';
import {initialLedger,validLedger,reconcileCommitted,reserveOperation,finishOperation,RecoveryExhaustedError,type RecoveryOperation} from './recoveryManager';
import {DEFAULT_ASR_IDLE_MS,DEFAULT_STREAM_OPEN_IDLE_MS,DEFAULT_STREAM_DECODE_IDLE_MS,DEFAULT_STREAM_RESAMPLE_IDLE_MS,DEFAULT_STREAM_PCM_IDLE_MS,WEBGPU_WINDOW_LIMIT_MS,WEBGPU_WINDOW_WALL_LIMIT_MS,StreamDecodeStalledError,WorkerDisposalError,withActivityWatchdog} from './ml/activityWatchdog';
import {ModelManager,type EnginePhase,type AsrModelId} from './ml/manager';
import {alignSpeakers,alignWordSpeakers,wordSpeakerSummary,diagnoseSpeakerTurns} from './ml/speakers';
import {downloadTranscript,formatTranscript,formatRecoveryText,transcriptFilename} from './formatTranscript';
import {addBenchmarkTiming,benchmarkNow,emptyBenchmark,recordWindowCommit,sampleMainThreadHeap,type JobBenchmark} from './benchmark';
import {addPerfTiming,collectDeviceHints,emptyPerformanceProfile,observeBackend,type PerfTimingKey} from './performance/profiler';
import {BackendPolicy,resourceFailure} from './performance/backendPolicy';
import {observeWasmThreads} from './performance/wasmThreads';
import {AsrPayloadPool,emptyMemoryObservations,observePayload,shouldReleaseAfterQueue} from './performance/memoryPolicy';
import {emptyStorageUi,ProgressGate,shouldPersistStreamEvent,type StorageUiObservations} from './performance/storageUiPolicy';
import {emptySpeakerPerformance,type SpeakerPassObservation} from './performance/speakerPerformance';
import {overlapAdmission,overlapJobBlock,readOverlapRequest,SpeakerOverlapGuard,type OverlapAdmission} from './performance/speakerOverlap';
import {captureRunContext} from './performance/runContext';
import {AudioPipeline,emptyPipeline} from './performance/audioPipeline';
import {prepareStreamWindow,type PreparedStreamWindow} from './performance/prefetchStream';
import {ResourceManager,waitAtBoundary} from './performance/resourceManager';
import {IdleModelLease,shouldReleaseBeforeJob} from './performance/resourceLifecycle';
import {VAD_CONTRACT,SILERO_BLOB,validateVadReport,type VadReport} from './ml/vad';
import {buildSpeechWindows,validateSpeechPlan,SEGMENTATION_CONTRACT,type SpeechWindowPlan} from './speechSegmentation';
import {inspectRawAsr,inspectOwnedAsr,addAsrQuality,AsrQualityError} from './ml/asrQuality';
import {ALIGNMENT_CONTRACT,ALIGNMENT_MAX_SEGMENTS,alignmentInputs,alignmentMatches,alignmentSummary,alignmentExport,validateAlignmentReport,validateAlignmentCheckpoint,type AlignmentCheckpoint,type AlignmentReport} from './ml/forcedAlignment';
import {executionProfile,boundaryPauseMs,observeResourcePause,observeWindowPolicy} from './performance/resourcePolicy';
import type {PerformanceMode,ResourcePolicy} from './performance/types';
export type SpeakerOverlapProgress={state:'running'|'ready'|'fallback';percent:number|null;reason?:string};
export type ActiveWindows={wasm?:number;wasm2?:number;webgpu?:number;webgpu2?:number};
export type RunnerSnapshot={autoResumePending:boolean;logging:boolean;activeWindows?:ActiveWindows;speakerOverlap?:SpeakerOverlapProgress;jobs:Job[];busy:boolean;ready:boolean;activeId:string|null;notice:string;backend:string;enginePhase:EnginePhase;operation:string;queueCount:number;queuePaused:boolean;queuePausePending:boolean;speakerDownload:'idle'|'pending'|'loading';performanceMode:PerformanceMode;activeResourcePolicy:ResourcePolicy|null};
type StreamSession={audio:StreamedAudio;raw:StreamedAudio;reads:StreamReadQueue;windows:number;rotations:number;closed:boolean};
type SplitPart={part:number;totalParts:number};
type SpeechPlan={windows:AudioWindow[];initial:CheckpointProgress};
type SpeakerAudio=Float32Array|import('./ml/speakerStream').SpeakerSource;
type SpeakerTurns=Awaited<ReturnType<ModelManager['diarize']>>;
class MissingAsrWindows extends Error{
 constructor(count:number){super('Окон с пропусками: '+count+'. Текст доступен. Повторите только пропущенные окна.')}
}
type OverlapResult={turns:SpeakerTurns|null;elapsedMs:number;startedAt:number;endedAt:number;pass:SpeakerPassObservation|null;blocked:boolean};
type OverlapTestOptions=Pick<OverlapAdmission,'enabled'|'availableMiB'|'deviceMemoryGiB'|'logicalProcessors'>&{createManager:()=>ModelManager};
type JobPipeline=PipelineOrchestrator<Float32Array|StreamedAudio,SpeechPlan,SpeakerTurns>;
export class JobRunner{
 readonly manager:ModelManager;
 private readonly resources:ResourceManager;
 private readonly idleModelLease=new IdleModelLease();
 private resourceBlocked=false;
 private finalReadbackBlocked=false;
 private readonly backendPolicy:BackendPolicy;
 private readonly boundaryWait:typeof waitAtBoundary;
 private store:JobStore;
 private frozenLog?:Map<string,RecordingReport>;
 private state:RunnerSnapshot={autoResumePending:false,logging:false,jobs:[],busy:false,ready:false,activeId:null,notice:'',backend:'Не инициализировано',enginePhase:'idle',operation:'',queueCount:0,queuePaused:false,queuePausePending:false,speakerDownload:'idle',performanceMode:'medium',activeResourcePolicy:null};
 private listeners=new Set<()=>void>();
 private queue:string[]=[];
 private nextQueueOrder=0;
 private queueWrites:Promise<void>=Promise.resolve();
 private queueChanges=new Map<string,symbol>();
 private pendingQueueControl:{paused:boolean;revision:symbol}|undefined;
 private queueControlEpoch=0;
 private queueLoaded=false;
 private removing=new Set<string>();
 private cancelled=false;
 private abort:AbortController|null=null;
 private download:(text:string,name:string)=>void;
 private diagnosticDownload:typeof downloadDiagnosticJson;
 private decode?:(file:File,signal?:AbortSignal,recovery?:FfmpegFrameRecovery)=>Promise<Float32Array>;
 private openStream?:typeof openSelectedStream;
 private activeDecoder?:DecoderIdentity;
 private readonly requestedDecoder:AudioDecoderKind;
 private readonly checkpointArtifacts:boolean;
 private readonly vadEnabled:boolean;
 private readonly adaptiveSegmentation:boolean;
 private readonly alignmentEnabled:boolean;
 private readonly wordSpeakerEnabled:boolean;
 private readonly overlapOptions?:OverlapTestOptions;
 private readonly overlapRequest:ReturnType<typeof readOverlapRequest>;
 private overlapManager:ModelManager|null=null;
 private readonly createRecoveryManager?:()=>ModelManager;
 private readonly gigaWorkers=new Map<GigaLane,ModelManager>();
 private gpuAuxReady=false;
 private asrGpuDisabled=false;
 private asrCpuPoolDisabled=false;
 private recoveryManager:ModelManager|null=null;
 private overlapTask:Promise<OverlapResult>|null=null;
 private overlapRetirementFailed=false;
 private overlapAsrEndAt:number|null=null;
 private initialization:Promise<void>|undefined;
 private lease:Promise<unknown>|undefined;
 private committedWindows=new Map<string,number>();
 private asrHeartbeat:(()=>void)|null=null;
 private readonly progressGate=new ProgressGate();
 // Keep suppressed progress counters off the hot UI path. Flush on normal
 // durable writes, never trigger another notification for a dropped update.
 private suppressedProgress=new Map<string,number>();
 private readonly asrIdleMs:number;
 private readonly streamOpenIdleMs:number;
 private readonly streamDecodeIdleMs:number;
 private readonly streamResampleIdleMs:number;
 private readonly streamPcmIdleMs:number;
 private readonly streamRotateWindows:number;
 constructor(options:{speakerOverlap?:OverlapTestOptions;wordSpeakerEnabled?:boolean;alignmentEnabled?:boolean;adaptiveSegmentation?:boolean;vadEnabled?:boolean;checkpointArtifacts?:boolean;decoderPreference?:AudioDecoderKind;backendPolicy?:BackendPolicy;resources?:ResourceManager;boundaryWait?:typeof waitAtBoundary;store?:JobStore;manager?:ModelManager;createRecoveryManager?:()=>ModelManager;decode?:(file:File,signal?:AbortSignal,recovery?:FfmpegFrameRecovery)=>Promise<Float32Array>;openStream?:typeof openSelectedStream;download?:typeof downloadTranscript;downloadDiagnostic?:typeof downloadDiagnosticJson;asrIdleMs?:number;streamOpenIdleMs?:number;streamDecodeIdleMs?:number;streamResampleIdleMs?:number;streamPcmIdleMs?:number;streamRotateWindows?:number}={}){
  this.overlapOptions=options.speakerOverlap;
  this.createRecoveryManager=options.createRecoveryManager??(options.manager?undefined:()=>new ModelManager());
  // Injected runtimes remain deterministic unless a test explicitly enables overlap.
  this.overlapRequest=options.manager?{enabled:false,availableMiB:null}:readOverlapRequest();
  this.backendPolicy=options.backendPolicy??new BackendPolicy();
  this.resources=options.resources??new ResourceManager();this.boundaryWait=options.boundaryWait??waitAtBoundary;
  this.state={...this.state,performanceMode:this.resources.selected};
  this.store=options.store??new JobStore();this.manager=options.manager??new ModelManager();this.decode=options.decode;this.download=options.download??downloadTranscript;this.diagnosticDownload=options.downloadDiagnostic??downloadDiagnosticJson;
  this.openStream=options.openStream;
  // Injected runtimes are not the pinned production decoder/model. Tests may opt in explicitly.
  this.checkpointArtifacts=options.checkpointArtifacts??(!options.decode&&!options.openStream&&!options.manager);
  this.vadEnabled=options.vadEnabled??(!options.manager&&typeof location!=='undefined'&&new URLSearchParams(location.search).get('vad')==='silero');
  this.adaptiveSegmentation=options.adaptiveSegmentation??(!options.manager&&typeof location!=='undefined'&&new URLSearchParams(location.search).get('segmentation')==='adaptive');
  this.alignmentEnabled=options.alignmentEnabled??(!options.manager&&typeof location!=='undefined'&&new URLSearchParams(location.search).get('alignment')==='ctc');
  this.wordSpeakerEnabled=options.wordSpeakerEnabled??(!options.manager&&typeof location!=='undefined'&&new URLSearchParams(location.search).get('speakers')==='words');
   // Injected test/alternate runtimes do not claim to be real FFmpeg.
   this.requestedDecoder=options.decoderPreference??(options.decode||options.openStream?'legacy':chooseAudioDecoder(typeof location==='undefined'?'':location.search).kind);
  this.asrIdleMs=options.asrIdleMs??DEFAULT_ASR_IDLE_MS;
  this.streamOpenIdleMs=options.streamOpenIdleMs??DEFAULT_STREAM_OPEN_IDLE_MS;
  this.streamDecodeIdleMs=options.streamDecodeIdleMs??DEFAULT_STREAM_DECODE_IDLE_MS;
  this.streamResampleIdleMs=options.streamResampleIdleMs??DEFAULT_STREAM_RESAMPLE_IDLE_MS;
  this.streamPcmIdleMs=options.streamPcmIdleMs??DEFAULT_STREAM_PCM_IDLE_MS;
  this.streamRotateWindows=options.streamRotateWindows??DEFAULT_STREAM_ROTATE_WINDOWS;
  if(!Number.isSafeInteger(this.streamRotateWindows)||this.streamRotateWindows<1)throw new Error('Некорректный интервал ротации декодера.');
  this.manager.onLifecycleChange=event=>{
   this.progressGate.reset();
   this.set({enginePhase:event.phase,backend:event.backend??'Не инициализировано'});
  };
  this.manager.onProgress=(status,percent)=>{
   if(this.cancelled)return;
   const id=this.state.activeId;
   if(!id){if(this.progressGate.allow('manual:'+this.state.enginePhase,benchmarkNow()))this.set({operation:status});return}
   // Engine callbacks report progress INSIDE a 30s window. Never replace the
   // persisted whole-recording checkpoint or its percent with this value.
   const stage=this.job(id).stage;
   if(stage==='recognizing'){this.asrHeartbeat?.();return}
   if(!this.progressGate.allow(id+':'+stage,benchmarkNow())){
    this.suppressedProgress.set(id,(this.suppressedProgress.get(id)??0)+1);return;
   }
   this.patch(id,{status,percent:stage==='speakers'?percent:null});
  };
 }
 subscribe=(listener:()=>void)=>{this.listeners.add(listener);return()=>{this.listeners.delete(listener)}};
 snapshot=()=>this.state;
 setPerformanceMode(mode:PerformanceMode){this.resources.select(mode);this.set({performanceMode:this.resources.selected})}
 private set(patch:Partial<RunnerSnapshot>){
  if((Object.keys(patch) as (keyof RunnerSnapshot)[]).every(key=>Object.is(this.state[key],patch[key])))return;
  this.state={...this.state,...patch};this.listeners.forEach(fn=>fn());
 }
 private markWindow(backend:string,window?:number){
  if(backend!=='webgpu'&&backend!=='webgpu2'&&backend!=='wasm'&&backend!=='wasm2')return;
  const activeWindows={...this.state.activeWindows};
  if(window===undefined)delete activeWindows[backend];else activeWindows[backend]=window;
  this.set({activeWindows:activeWindows.wasm||activeWindows.wasm2||activeWindows.webgpu||activeWindows.webgpu2?activeWindows:undefined});
  const id=this.state.activeId;
  if(window!==undefined&&id&&this.state.logging){
   const cpu=Number(Boolean(activeWindows.wasm))+Number(Boolean(activeWindows.wasm2));
   const gpu=Number(Boolean(activeWindows.webgpu))+Number(Boolean(activeWindows.webgpu2));
   const prior=this.job(id).benchmark?.asrCompute;
   if(cpu>(prior?.peakActiveCpuWindows??-1)||gpu>(prior?.peakActiveGpuWindows??-1)||cpu+gpu>(prior?.peakConcurrentWindows??-1)||cpu===2&&gpu===2&&!prior?.fourLaneOverlapObserved)this.observeAsrResources(id);
  }
 }
 private patch(id:string,patch:Partial<Job>){this.set({jobs:this.state.jobs.map(j=>j.id===id?{...j,...patch,updated:Date.now()}:j)})}
 private job(id:string){const job=this.state.jobs.find(j=>j.id===id);if(!job)throw new Error('Задание не найдено.');return job}
 // Check only at scheduling boundaries, not in UI callbacks or polling loops.
 private sampleAdaptiveBudget(id:string,allocationFailure=false){
  const changed=allocationFailure?this.resources.noteAllocationFailure():this.resources.sampleMemoryPressure();
  const policy=this.resources.policy();
  if(changed){
   this.set({activeResourcePolicy:policy});
   this.bench(id,b=>({...b,resources:b.resources?{...b.resources,lastPolicy:policy}:undefined}));
   this.observeAsrResources(id,undefined,undefined,undefined,policy.adaptiveBudget?.reason==='allocation-failure'?'allocation-failure':'heap-limit');
  }
  return policy;
 }
 private primaryGpuExplicit(){
  return this.manager.gpuBinding?.binding==='explicit-device'&&this.manager.gpuBinding.state==='session-ready';
 }
 private observedGpuSessions(){
  const primary=this.manager.capabilities?.active==='webgpu'&&this.manager.gpuBinding?.state!=='lost'?1:0;
  const auxiliary=this.gigaWorkers.get('webgpu2');
  return primary+(this.gpuAuxReady&&auxiliary?.gpuBinding?.state==='session-ready'?1:0);
 }
 private observeAsrResources(id:string,lane?:string,outcome?:'success'|'failure',failure?:ReturnType<typeof gpuFailureReason>,poolRestriction?:string){
  const policy=this.resources.policy(),manager=this.manager;
  this.bench(id,b=>({...b,asrCompute:observeAsrCompute(b.asrCompute,{
   requestedMode:policy.requested,effectiveMode:policy.effective,probe:manager.gpuChoice,
   binding:manager.gpuBinding,auxiliaryBinding:this.gigaWorkers.get('webgpu2')?.gpuBinding,fallback:manager.gpuFallback,
   activeGpuSessions:this.observedGpuSessions(),
   activeWindows:this.state.activeWindows?{cpu:Number(Boolean(this.state.activeWindows.wasm))+Number(Boolean(this.state.activeWindows.wasm2)),gpu:Number(Boolean(this.state.activeWindows.webgpu))+Number(Boolean(this.state.activeWindows.webgpu2))}:undefined,
   lane:lane===undefined?undefined:asrComputeLane(lane),outcome,failure,poolRestriction
  })}));
 }
 private bench(id:string,update:(previous:JobBenchmark)=>JobBenchmark){
  if(!this.state.logging)return;
  const next=sampleMainThreadHeap(update(this.job(id).benchmark??emptyBenchmark()));
  this.patch(id,{benchmark:next});
 }
 private perf(id:string,key:PerfTimingKey,ms:number){
  const b=this.job(id).benchmark;if(!b?.profiler)return;
  this.bench(id,current=>({...current,profiler:addPerfTiming(current.profiler!,key,ms)}));
 }
 private storageUi(id:string,key:keyof Omit<StorageUiObservations,'version'>,count=1){
  if(!this.job(id).benchmark)return;
  this.bench(id,b=>{const current=b.storageUi??emptyStorageUi();return {...b,storageUi:{...current,[key]:current[key]+count}}});
 }
 private flushProgressCounters(id:string){
  const count=this.suppressedProgress.get(id)??0;this.suppressedProgress.delete(id);
  if(count)this.storageUi(id,'suppressedProgressUpdates',count);
 }
 private async timedMetadata(id:string){
  const started=benchmarkNow();
  try{await this.persist(id)}finally{this.perf(id,'metadataPersistence',benchmarkNow()-started)}
 }
 private async inspectPcm(id:string,pcm:Float32Array,signal?:AbortSignal):Promise<AudioInspectionReport>{
  this.traceEvent(id,'audio-check-start','audio',{pcmSamples:pcm.length});
  await this.persist(id);
  try{
   const started=benchmarkNow();
   const onProgress=(done:number,total:number)=>this.set({operation:`Проверка аудио: окно ${done}/${total}`});
   const report=await inspectDecodedPcm(pcm,{signal,onProgress});
   this.bench(id,b=>addBenchmarkTiming(b,'pcmCheckMs',benchmarkNow()-started));
   this.patch(id,{audioCheck:{status:'passed',checkedAt:Date.now(),report}});
   this.traceEvent(id,'audio-check-pass','audio',{pcmSamples:report.pcmSamples,totalWindows:report.windowCount,pcmQuality:report.quality});
   await this.persist(id);
   return report;
  }catch(error){
   if(!this.cancelled){
    const problem=error instanceof AudioValidationError?error.message:'Проверка PCM не завершена. Повторите проверку или проверьте декодирование.';
    this.patch(id,{audioCheck:{status:'failed',checkedAt:Date.now(),problem}});
    this.traceEvent(id,'audio-check-error','audio',{errorKind:traceErrorKind(error),...pcmValidationFields(error),...ffmpegFailureFields(error)});
    try{await this.persist(id)}catch{/* Preserve the original failure and existing checkpoint. */}
   }
   throw error;
  }
 }
 private traceEvent(id:string,code:TraceCode,phase:TracePhase,fields:Omit<TraceEvent,'at'|'phase'|'code'>={}){
  if(!this.state.logging)return;
  const job=this.job(id);
  const decoder=this.activeDecoder??job.decoderIdentity;
   const event:TraceEvent={at:Date.now(),phase,code,...(decoder?{decoderKind:decoder.kind,decoderRoute:decoder.route}:{}),...fields};
   if(['job-start','audio-start','audio-ready','model-start','model-ready','window-start','window-pcm-ready','asr-dispatched','window-result','checkpoint-committed','speaker-start','speaker-result','speaker-error','job-complete','job-error','job-cancelled'].includes(code)){
    memoryMark(code,{window:event.window,pcmBytes:typeof event.pcmSamples==='number'?event.pcmSamples*4:undefined});
   }
   const pipelineObservations=observePipeline(job.pipelineObservations,event);
   this.patch(id,{trace:appendTrace(job.trace,event),pipelineObservations});
 }
 init({logging,autoResume=false}:{logging?:boolean;autoResume?:boolean}={}){return this.initialization??=(async()=>{
  try{
   const disk=await this.store.list(false),exit=consumePageExit();
   const jobs=disk.map(j=>recoverJob({...j},exit?.jobId===j.id?exit.event:null));
   // Only explicitly enqueued work is automatically restored; in-flight ASR
   // becomes interrupted but retains its position for one-click resume.
   this.nextQueueOrder=disk.reduce((max,j)=>validQueueOrder(j.queueOrder)?Math.max(max,j.queueOrder):max,0);
   for(const job of jobs){
    // Older builds removed stalled jobs from FIFO on this specific ledger error.
    if(job.stage!=='error'||job.error!=='Предыдущее окно не завершено.'||!validLedger(job.recoveryLedger)||job.asrComplete)continue;
    if(reconcileCommitted(job.recoveryLedger,job.nextWindow)===job.recoveryLedger)continue;
    job.stage='interrupted';job.error=undefined;job.status='Восстановлено с контрольной точки';
    if(!validQueueOrder(job.queueOrder))job.queueOrder=this.nextQueueOrder=nextQueueOrder(this.nextQueueOrder);
   }
   const ordered=orderQueue(jobs.filter(j=>j.stage==='queued'||j.stage==='interrupted'));
   this.queue=ordered.map(j=>j.id);
   for(const job of disk)this.committedWindows.set(job.id,job.nextWindow);
   if(logging!==true){
    try{this.frozenLog=await this.store.pausedDiagnostics(jobs)}catch{this.frozenLog=new Map();this.set({notice:'Не удалось загрузить настройку журнала.'})}
    if(logging===false&&!this.frozenLog)this.frozenLog=this.reports(jobs);
   }
   setMemoryLogging(!this.frozenLog);
   this.set({jobs,logging:!this.frozenLog,queueCount:this.queue.length});
   const control=await this.store.queueControl();
   this.queueLoaded=true;
   this.set({queuePaused:control.paused,autoResumePending:autoResume&&!control.paused&&this.queue.length>0});
   // Store the reconstructed stop diagnostic after reload, not in an unload handler.
   for(let i=0;i<jobs.length;i++)if(disk[i].stage!==jobs[i].stage){
    try{await this.store.save(jobs[i])}catch(error){this.set({notice:'Не удалось сохранить диагностику восстановления: '+message(error)})}
   }
  }catch(error){this.set({queuePaused:true,notice:'Не удалось открыть сохранённые задания или очередь: '+message(error)})}
  finally{this.set({ready:true})}
 })()}
 private async persist(id:string){
  this.flushProgressCounters(id);
  try{const job={...this.job(id)};delete job.volatileSegments;await this.store.save(job);this.committedWindows.set(id,job.nextWindow)}catch(error){this.set({notice:'Не удалось сохранить результат в браузере. Скачайте доступный TXT. '+message(error)});throw new Error('Ошибка локального сохранения. Текст остаётся доступен в этой вкладке.')}
 }
 // Persist the text and nextWindow in ONE transaction, THEN publish progress.
 // If the transaction fails, keep the uncommitted text only in the open tab
 // for immediate export; it is never considered part of the durable checkpoint.
 private async commit(id:string,patch:Partial<Job>,volatileText?:TranscriptSegment[]){
  this.flushProgressCounters(id);
  const durable:Job={...this.job(id),...patch,updated:Date.now()};
  delete durable.volatileSegments;
  try{await this.store.save(durable)}catch(error){
   if(volatileText)this.patch(id,{volatileSegments:volatileText});
   this.traceEvent(id,'checkpoint-error','checkpoint',{errorKind:'storage',committedWindows:this.job(id).nextWindow});
   this.set({notice:'Не удалось сохранить контрольную точку. Скачайте TXT до закрытия вкладки. '+message(error)});
   throw new Error('Ошибка локального сохранения. Номер сохранённого окна не изменён.');
  }
  this.committedWindows.set(id,durable.nextWindow);
  this.set({jobs:this.state.jobs.map(j=>j.id===id?durable:j)});
 }
 setEnhancement(id:string,enhancement:Enhancement){
  const job=this.job(id);
  if(this.state.activeId===id||!['waiting','queued'].includes(job.stage)||job.decoderIdentity||job.nextWindow||job.recoveryLedger||job.asrComplete)return;
  this.patch(id,{params:{...job.params,enhancement}});
  this.saveQueueChange(id);
 }
 async add(files:File[],params:JobParams,autoQueue=false){
  await this.init();
  for(const file of files){
   try{
    validateFile(file);
    const space=await globalThis.navigator?.storage?.estimate?.().catch(()=>undefined);
    if(space?.quota&&space.usage!==undefined&&space.quota-space.usage<file.size)throw new Error('Недостаточно места в хранилище браузера.');
    const job=createJob(file,params);
    job.recordedDate=await recordingDate(job.name,file,job.updated);
    await this.store.save(job,file);memoryMark('file-added',{bytes:file.size});this.committedWindows.set(job.id,0);this.set({jobs:[...this.state.jobs,job]});
    if(autoQueue)this.enqueue(job.id);
    if(typeof document!=='undefined')void audioDuration(file).then(async duration=>{
     const current=this.state.jobs.find(j=>j.id===job.id);
     if(!duration||!current||current.id===this.state.activeId)return;
     if(current.stage!=='waiting'&&current.stage!=='queued')return;
     this.patch(job.id,{duration});
     if(current.stage==='queued')this.saveQueueChange(job.id);
     else try{await this.persist(job.id)}catch{/* Notice is set by persist. */}
    });
   }catch(error){this.set({notice:`${file.name}: ${message(error)}`})}
  }
 }
 async remove(id:string){
  if(this.finalReadbackBlocked||this.state.activeId===id||this.queue.includes(id)||this.removing.has(id))return;
  this.removing.add(id);
  try{
   await this.ensureQueueSaved();
   await this.store.remove(id);
   this.frozenLog?.delete(id);
   this.committedWindows.delete(id);
   this.set({jobs:this.state.jobs.filter(j=>j.id!==id)});
  }catch(error){this.set({notice:message(error)})}
  finally{this.removing.delete(id)}
 }
 enqueue(id:string,params?:JobParams){
  const job=this.job(id);
  if(!this.queueLoaded||this.finalReadbackBlocked||this.state.activeId===id||this.removing.has(id))return;
  if(this.queue.includes(id)){if(!this.state.queuePaused)void this.drain();return}
  // ASR parameters are captured on first start. Explicit retry may change only
  // clustering, before immutable word/final output is committed.
  if(job.stage==='waiting'&&params&&!job.decoderIdentity&&!job.recoveryLedger&&job.nextWindow===0&&!job.asrComplete)this.patch(id,{params:{...params,...(job.params.enhancement?{enhancement:job.params.enhancement}:{})}});
  else if(params&&job.params.diarize&&!job.finalizationPending&&!job.wordSpeakerStats&&job.stage!=='done'&&params.clustering!==undefined)this.patch(id,{params:{...job.params,clustering:params.clustering}});
  let order:number;try{order=nextQueueOrder(this.nextQueueOrder)}catch(error){this.set({notice:message(error)});return}this.nextQueueOrder=order;
  this.queue.push(id);
  this.patch(id,{stage:'queued',status:'В очереди',error:undefined,queueOrder:order,queuePriority:queuePriority(job.queuePriority),finalQuality:undefined});
  this.sortQueue();this.set({queueCount:this.queue.length});
  this.saveQueueChange(id);
  void this.drain();
 }
 dequeue(id:string){
  const index=this.queue.indexOf(id);
  if(this.finalReadbackBlocked||index<0||this.state.activeId===id)return;
  const job=this.job(id);
  this.queue.splice(index,1);
  // Keep the file and any checkpoints so the user can rejoin the queue later.
  const hasProgress=job.nextWindow>0||job.asrComplete||job.stage==='interrupted'||Boolean(job.decoderIdentity||job.recoveryLedger);
  this.patch(id,{queueOrder:undefined,stage:hasProgress?'interrupted':'waiting',status:'Убрано из очереди'});
  this.set({queueCount:this.queue.length,autoResumePending:this.state.autoResumePending&&this.queue.length>0});
  this.saveQueueChange(id);
 }
 private sortQueue(){
  const ids=new Set(this.queue);
  this.queue=orderQueue(this.state.jobs.filter(j=>ids.has(j.id)),this.state.activeId).map(j=>j.id);
 }
 setQueuePriority(id:string,priority:QueuePriority){
  if(this.finalReadbackBlocked||!this.queue.includes(id)||this.state.activeId===id||this.removing.has(id)||!['normal','high'].includes(priority))return;
  if(queuePriority(this.job(id).queuePriority)===priority)return;
  this.patch(id,{queuePriority:priority});this.sortQueue();this.saveQueueChange(id);
 }
 private requestQueueControl(paused:boolean){
  if(!this.state.ready||!this.queueLoaded)return;
  const change={paused,revision:Symbol()};
  this.pendingQueueControl=change;this.queueControlEpoch++;
  this.set({queuePaused:paused,queuePausePending:true,autoResumePending:false});
  this.queueWrites=this.queueWrites.catch(()=>{}).then(()=>this.persistQueueControl(change));
  void this.queueWrites.catch(()=>{if(this.pendingQueueControl?.revision===change.revision)this.set({queuePaused:true,notice:'Не удалось сохранить состояние очереди. Новые задания остановлены; повторите продолжение очереди.'})});
 }
 private async persistQueueControl(change:{paused:boolean;revision:symbol}){
  if(this.pendingQueueControl?.revision!==change.revision)return;
  await this.store.setQueuePaused(change.paused);
  if(this.pendingQueueControl?.revision===change.revision){
   this.pendingQueueControl=undefined;
   this.set({queuePaused:change.paused,queuePausePending:false});
  }
 }
 pauseQueue(){this.requestQueueControl(true)}
 resumeRestoredQueue(id:string){
  if(!this.state.autoResumePending||this.state.busy||this.queue[0]!==id)return;
  this.set({autoResumePending:false});
  // Recheck the durable pause under the Web Lock, without overriding another tab.
  void this.drain();
 }
 resumeQueue(){
  if(this.finalReadbackBlocked){this.set({notice:'Итоговое сохранение не подтверждено. Обновите страницу для проверки контрольной точки.'});return}
  if(!this.state.ready||!this.queueLoaded)return;
  this.requestQueueControl(false);
  if(!this.state.busy&&this.queue.length)void this.drain();
 }
 private continuePending(){
  if((this.queue.length&&!this.state.queuePaused)||this.state.speakerDownload==='pending')void this.drain();
 }
 private async persistQueueChange(id:string,revision:symbol){
  if(this.queueChanges.get(id)!==revision)return;
  await this.persist(id);
  if(this.queueChanges.get(id)===revision)this.queueChanges.delete(id);
 }
 private saveQueueChange(id:string){
  const revision=Symbol();
  this.queueChanges.set(id,revision);
  this.queueWrites=this.queueWrites.catch(()=>{}).then(()=>this.persistQueueChange(id,revision));
  void this.queueWrites.catch(()=>{});
 }
 private async ensureQueueSaved(){
  // Serialize retries with subsequent queue edits, including removals. Only clear
  // the exact revision that was written so a newer edit is never dropped.
  let pending:Promise<void>;
  do{
   pending=this.queueWrites;
   await pending.catch(()=>{});
   if(pending!==this.queueWrites)continue;
   if(!this.queueChanges.size&&!this.pendingQueueControl)return;
   const changes=[...this.queueChanges],control=this.pendingQueueControl;
   this.queueWrites=this.queueWrites.catch(()=>{}).then(async()=>{
    if(control&&this.pendingQueueControl?.revision===control.revision)await this.persistQueueControl(control);
    for(const [id,revision] of changes){
     if(this.queueChanges.get(id)===revision)await this.persistQueueChange(id,revision);
    }
   });
   await this.queueWrites;
  }while(pending!==this.queueWrites);
 }
 private async exclusive(task:()=>Promise<void>){
  // Web Locks prevents two tabs from running heavy models and overwriting the
  // same checkpoint. When unavailable, refuse concurrent recovery guarantees.
  if(typeof navigator!=='undefined'&&navigator.locks){
   await navigator.locks.request('iscribe-processing-v1',{ifAvailable:true},async lock=>{
    if(!lock)throw new Error('Обработка уже идёт в другой вкладке iScribe. Дождитесь завершения и обновите эту страницу.');
    await task();
   });
  }else await task();
 }
 private get lifecycleBlocked(){return this.resourceBlocked||this.manager.resourceBlocked||this.overlapRetirementFailed||Boolean(this.overlapManager?.resourceBlocked)}
 private blockResources(){
  this.resourceBlocked=true;this.idleModelLease.cancel();
  this.set({notice:'Не подтверждено завершение Worker. Новые задания остановлены; сохранённый текст доступен. Обновите страницу для нового сеанса.'});
 }
 private scheduleIdleRelease(){
  this.idleModelLease.cancel();
  if(this.lifecycleBlocked||!this.manager.active||!this.manager.releaseIdle)return;
  this.idleModelLease.schedule(()=>{
   if(this.state.busy)return;
   try{this.manager.releaseIdle()}
   catch{if(this.manager.resourceBlocked)this.blockResources();else this.set({notice:'Не удалось полностью подтвердить освобождение модели.'})}
  });
 }
 private releaseIdleModel(id:string){
  try{
   if(this.manager.releaseIdle?.())this.bench(id,b=>{const memory=b.memory??emptyMemoryObservations();return {...b,memory:{...memory,idleModelReleases:memory.idleModelReleases+1}}});
  }catch{
   this.bench(id,b=>{const memory=b.memory??emptyMemoryObservations();return {...b,memory:{...memory,releaseFailures:memory.releaseFailures+1}}});
   if(this.manager.resourceBlocked)this.blockResources();
   else this.set({notice:'Не удалось полностью подтвердить освобождение модели. Сохранённый текст доступен.'});
  }
 }
 private async drain(){
  if(this.finalReadbackBlocked||this.state.busy||!this.queueLoaded||((this.state.queuePaused||this.state.autoResumePending)&&this.state.speakerDownload!=='pending'))return;
  if(this.lifecycleBlocked){this.blockResources();return}
  this.idleModelLease.cancel();
  this.set({busy:true});
  try{
   await this.ensureQueueSaved();
   this.lease=this.exclusive(async()=>{
    while(this.queue.length||this.state.speakerDownload==='pending'){
     if(this.lifecycleBlocked){this.blockResources();break}
     await this.ensureQueueSaved();
     if(this.state.speakerDownload==='pending'){
      await this.downloadSpeakers();
      continue;
     }
     if(this.state.queuePaused||this.state.autoResumePending)break;
     // Read the durable pause under the processing lease before dispatch.
     // A concurrent local control change must win over the stale read.
     const epoch=this.queueControlEpoch,control=await this.store.queueControl();
     if(epoch!==this.queueControlEpoch||this.pendingQueueControl)continue;
     if(control.paused){this.set({queuePaused:true});break}
     if(this.queueChanges.size)continue;
     this.sortQueue();const id=this.queue[0];
     if(!id)break;
     if(!this.state.jobs.some(j=>j.id===id&&j.queueOrder!==undefined)){
      this.queue.shift();this.set({queueCount:this.queue.length});continue;
     }
     this.cancelled=false;this.abort=new AbortController();this.resources.beginRun();this.asrGpuDisabled=false;this.asrCpuPoolDisabled=false;this.manager.forceSingleWasmThread=false;this.manager.resourcePolicy=this.resources.policy();this.set({activeId:id,activeResourcePolicy:null});
     const runStarted=benchmarkNow();let runTimeRecorded=false;
     try{
      const upcoming=this.job(id);
      if(shouldReleaseBeforeJob(this.resources.selected,this.manager.active,upcoming.params.model,upcoming.asrComplete))this.releaseIdleModel(id);
      if(this.lifecycleBlocked)throw new WorkerDisposalError();
      await this.execute(id);
      if((this.queue.length<=1||this.state.queuePaused)&&shouldReleaseAfterQueue(this.resources.selected,collectDeviceHints().deviceMemoryGiB,this.manager.active))this.releaseIdleModel(id);
      this.bench(id,b=>addBenchmarkTiming(b,'runMs',benchmarkNow()-runStarted));runTimeRecorded=true;
      await this.persist(id);
     }catch(error){
      if(error instanceof WorkerDisposalError||this.manager.resourceBlocked)this.blockResources();
      this.releaseIdleModel(id);
      this.bench(id,b=>({...addBenchmarkTiming(b,'runMs',runTimeRecorded?0:benchmarkNow()-runStarted),failedRuns:b.failedRuns+1}));
      const job=this.job(id);
      const readbackFailed=Boolean(error&&typeof error==='object'&&'code' in error&&error.code==='final-readback-failed');
      const finalBlocked=error instanceof FinalQualityError||readbackFailed;
      const failure=createFailureDiagnostic(job,this.cancelled?'cancelled':'execution-error',message(error),job.backend??this.state.backend,this.committedWindows.get(id)??job.nextWindow);
      this.traceEvent(id,this.cancelled?'job-cancelled':'job-error','job',{errorKind:this.cancelled?'cancelled':traceErrorKind(error),committedWindows:job.nextWindow,backend:traceBackend(job.backend??this.state.backend)});
      const unopened=error instanceof RecoveryExhaustedError&&error.operation==='stream-open'&&!job.nextWindow;
      this.patch(id,{stage:this.cancelled?'cancelled':job.asrComplete||error instanceof MissingAsrWindows?'partial':'error',status:this.cancelled?'Отменено. Полученный текст сохранён.':error instanceof MissingAsrWindows?'Текст сохранён с пропусками':finalBlocked?'Итоговая проверка не пройдена. Проверьте сохранённый текст.':job.asrComplete?'Текст готов. Разделение говорящих не завершено.':unopened?'Не удалось открыть аудио. Распознавание не началось.':error instanceof RecoveryExhaustedError?'Лимит восстановления исчерпан. Сохранённый текст доступен.':'Обработка прервана. Можно продолжить.',error:this.cancelled?undefined:unopened?'Обе попытки открытия исчерпаны. Добавьте запись как новое задание.':message(error),percent:null,failure,queueOrder:undefined});
      if(readbackFailed){this.finalReadbackBlocked=true;this.pauseQueue();/* Do not rewrite an unverified durable result. */}
      else try{await this.persist(id)}catch{this.pauseQueue();/* Do not dispatch another job after an uncertain terminal write. */}
      if(!this.cancelled&&!finalBlocked&&this.job(id).asrComplete){try{await this.export(id,'plain');this.set({notice:'Разделение говорящих не завершено. Автоскачивание готового текста запрошено; ручные кнопки доступны.'})}catch{/* Manual exports remain available. */}}
     }finally{
      this.suppressedProgress.delete(id);this.progressGate.reset();this.activeDecoder=undefined;
      this.manager.resourcePolicy=null;this.queue=this.queue.filter(queuedId=>queuedId!==id);this.set({activeId:null,activeWindows:undefined,activeResourcePolicy:null,queueCount:this.queue.length});
     }
    }
   });await this.lease;
  }catch(error){
   // Do not drop persistent queue entries when another tab owns the Web Lock
   // or the browser cannot commit queue metadata. Retry from this checkpoint.
   if(this.state.speakerDownload==='pending')this.set({speakerDownload:'idle'});
   this.set({...(this.pendingQueueControl?{queuePaused:true}:{}),notice:'Запуск очереди отложен. Если причина в хранилище, очередь могла не сохраниться — не закрывайте страницу до устранения ошибки. '+message(error)});
  }finally{this.asrHeartbeat=null;this.set({busy:false,activeId:null,operation:'',queueCount:this.queue.length});this.abort=null;this.lease=undefined;
   if(this.lifecycleBlocked)this.blockResources();else this.scheduleIdleRelease()
  }
 }
 private reserveAttempt(id:string,operation:RecoveryOperation,unit=0){
  const job=this.job(id);
  try{
   // Legacy counters contain reservations, not proof of actual execution.
   // Do not silently grant an extra attempt to a previously retried
   // unfinished decoder operation when upgrading old records.
   if(!job.recoveryLedger?.operations[operation]){
    if(operation==='full-decode'&&(job.fullDecodeRecoveries??0)>0&&job.audioCheck?.status!=='passed'&&job.nextWindow===0)
     throw new RecoveryExhaustedError(operation,'operation');
    if(operation==='stream-window'&&job.streamRecovery?.window===unit&&job.streamRecovery.windowRecoveries>0)
     throw new RecoveryExhaustedError(operation,'operation');
   }
   const ledger=job.recoveryLedger??initialLedger((job.fullDecodeRecoveries??0)+(job.streamRecovery?.totalRecoveries??0));
   const next=reserveOperation(ledger,operation,unit);
   const attempts=next.operations[operation]!.attempts;
   const patch:Partial<Job>={recoveryLedger:next};
   if(operation==='full-decode'&&attempts===2){
    if((job.fullDecodeRecoveries??0)>=1)throw new RecoveryExhaustedError(operation,'operation');
    patch.fullDecodeRecoveries=1;
   }
   if(operation==='stream-window'&&attempts===2){
    const budget=advanceStreamRecovery(unit,job.streamRecovery);
    if(!budget)throw new RecoveryExhaustedError(operation,'operation');
    patch.streamRecovery=budget;
   }
   this.patch(id,patch);
   this.traceEvent(id,'recovery-reserved','checkpoint',{recoveryOperation:operation,window:unit||undefined,attempt:attempts,recoveryCount:next.totalRecoveries});
   return attempts;
  }catch(error){
   if(error instanceof RecoveryExhaustedError)this.traceEvent(id,'recovery-exhausted','checkpoint',{recoveryOperation:operation,window:unit||undefined,recoveryLimit:error.limit,recoveryCount:job.recoveryLedger?.totalRecoveries});
   throw error;
  }
 }
 private finishAttempt(id:string,operation:RecoveryOperation,unit=0){
  this.patch(id,{recoveryLedger:finishOperation(this.job(id).recoveryLedger!,operation,unit)});
 }
 private confirmReusedAttempt(id:string,operation:RecoveryOperation,unit=0){
  const previous=this.job(id).recoveryLedger?.operations[operation];
  if(previous?.unit===unit&&!previous.done)this.finishAttempt(id,operation,unit);
 }
 private async readAudio(id:string,file:File){
  const signal=this.abort!.signal;
  const identity=this.activeDecoder!;
  if(import.meta.env.MODE!=='test'||identity.route==='windowed'){
   this.reserveAttempt(id,'stream-open');await this.persist(id);this.check();
   try{
    const audio=await this.openGuardedStream(file,signal);
    if(audio.repaired)this.traceEvent(id,'decoder-frame-recovered','audio',{streamStage:'open',decoderActualSamples:audio.length});
    this.finishAttempt(id,'stream-open');return audio;
   }catch(error){
    this.traceEvent(id,'decoder-open-error','audio',{streamStage:'open',errorKind:traceErrorKind(error),...pcmValidationFields(error),...ffmpegFailureFields(error)});throw error;
   }
  }
  // Only deterministic test fixtures supply an in-memory decoder.
  const decode=this.decode;if(!decode)throw new CheckpointIntegrityError();
  let retryFrameExpected:number|undefined;
  for(;;){
   const attempt=this.reserveAttempt(id,'full-decode');
   if(retryFrameExpected!==undefined)this.patch(id,{fullFrameRecoveryExpectedSamples:retryFrameExpected});
   await this.persist(id);this.check();
   const job=this.job(id),expected=job.fullFrameRecoveryExpectedSamples;
   try{
    const audio=await decode(file,signal,expected===undefined?undefined:{expectedSamples:job.nextWindow>0&&job.duration!==undefined?Math.round(job.duration*16000):expected,estimateOnly:job.nextWindow===0&&!job.asrComplete,onRecovered:(diagnostic,actualSamples)=>{
      this.traceEvent(id,'decoder-frame-recovered','audio',{streamStage:'decode',decoderDetails:diagnostic.details,decoderErrorLines:diagnostic.errorLines,decoderExpectedSamples:expected,decoderActualSamples:actualSamples});
      if(job.nextWindow===0&&actualSamples!==undefined&&Math.abs(actualSamples-expected)>4000)this.traceEvent(id,'decoder-duration-estimate-mismatch','audio',{decoderExpectedSamples:expected,decoderActualSamples:actualSamples});
     }});
    this.check();

    this.finishAttempt(id,'full-decode');return audio;
   }catch(error){
    this.traceEvent(id,'decoder-full-error','audio',{attempt,streamStage:'decode',errorKind:traceErrorKind(error),...pcmValidationFields(error),...ffmpegFailureFields(error)});
    this.check();signal.throwIfAborted();
    retryFrameExpected=identity.kind==='ffmpeg'&&job.nextWindow===0&&!job.asrComplete&&canRecoverFfmpegFrame(error)
     ?frameRecoveryExpectedSamples(job.duration):undefined;
    if(attempt>=MAX_ASR_WINDOW_ATTEMPTS||retryFrameExpected===undefined&&!isRetryableFullDecodeError(error))throw error;
    this.patch(id,{status:retryFrameExpected!==undefined?'FFmpeg: восстановление аудиокадров · попытка 2/2':'Повторное декодирование FFmpeg · попытка 2/2'});
    this.traceEvent(id,'decoder-full-retry','audio',{attempt:2,streamStage:'decode',...ffmpegFailureFields(error)});
   }
  }
 }
 // Every decoder opening owns a separate abort signal. A late resolution
 // after timeout/cancellation is disposed and cannot become the active decoder.
 private async openGuardedStream(file:File,parent:AbortSignal):Promise<StreamedAudio>{
  parent.throwIfAborted();
  const controller=new AbortController();
  const abort=()=>controller.abort();
  parent.addEventListener('abort',abort,{once:true});
  try{
   const audio=await withActivityWatchdog(async()=>{
    const open=this.openStream??providerForDecoder(this.activeDecoder?.kind??'legacy').openStream;
     const opened=await open(file,controller.signal);
    if(controller.signal.aborted){opened.close();controller.signal.throwIfAborted()}
    return opened;
   },{
    timeoutMs:this.streamOpenIdleMs,pollMs:Math.min(1000,Math.max(5,this.streamOpenIdleMs/4)),
    signal:parent,onTimeout:abort,timeoutError:()=>new StreamDecodeStalledError('open')
   });
   if(parent.aborted){audio.close();parent.throwIfAborted()}
   let closed=false,closeFailed=false,closeError:unknown;
   return {...audio,close:()=>{
    // The watchdog may swallow a disposal exception to reject its pending
    // read. A subsequent recovery must still see that exception and stop.
    if(closed){if(closeFailed)throw closeError;return}closed=true;
    parent.removeEventListener('abort',abort);
    try{audio.close()}catch(error){closeFailed=true;closeError=error;throw error}finally{controller.abort()}
   }};
  }catch(error){parent.removeEventListener('abort',abort);controller.abort();throw error}
 }
 private check(){if(this.cancelled)throw new Error('Отменено.')}
 private async execute(id:string){
  const disk=await this.store.get(id);this.check();
  if(disk&&(disk.asrComplete||disk.nextWindow>this.job(id).nextWindow||disk.decoderIdentity!==undefined||disk.fullDecodeRecoveries!==undefined||disk.sourceFingerprint!==undefined||disk.recoveryLedger!==undefined||disk.windowPlan!==undefined||disk.asrQuality!==undefined||disk.alignmentCheckpoint!==undefined||disk.wordSpeakerStats!==undefined||disk.finalizationPending!==undefined||disk.finalQuality!==undefined||disk.pipelineObservations!==undefined)){
   this.patch(id,{...disk,stage:'queued',recoveryLedger:disk.recoveryLedger&&reconcileCommitted(disk.recoveryLedger,disk.nextWindow)});this.committedWindows.set(id,disk.nextWindow);
  }
  const resumed=this.job(id).nextWindow>0||this.job(id).asrComplete;
  const jobAtStart=this.job(id);
  const context=captureRunContext(this.resources.selected,this.manager.active===jobAtStart.params.model,false,jobAtStart.nextWindow);
  this.bench(id,b=>({...b,profiler:b.profiler??emptyPerformanceProfile(),runs:b.runs+1,resumedRuns:b.resumedRuns+(resumed?1:0),...(b.runs===0?{firstRunContext:context}:{})}));
  this.traceEvent(id,'job-start','job',{committedWindows:this.job(id).nextWindow});
  this.traceEvent(id,'audio-start','audio');
  const pipeline:JobPipeline=new PipelineOrchestrator(this.abort!.signal,(event,error)=>{
   this.traceEvent(id,'pipeline-stage','job',{pipelineStage:event.stage,pipelineState:event.state,pipelineReason:event.reason,elapsedMs:event.elapsedMs,
    ...(event.state==='failed'||event.state==='cancelled'?{errorKind:event.state==='cancelled'?'cancelled':traceErrorKind(error),...pcmValidationFields(error),...ffmpegFailureFields(error),...(error instanceof CheckpointIntegrityError?{artifactIntegrityFailure:true}:{})}:{})});
  },benchmarkNow);
  let checkpoints:CheckpointManager|undefined;
  const file=await pipeline.run('preflight',async()=>{
  this.patch(id,{stage:'preparing',status:'Подготовка аудио',percent:null,error:undefined,volatileSegments:undefined,finalQuality:undefined});await this.persist(id);this.check();
  const file=await this.store.audio(id);this.check();if(!file)throw new Error('Исходное аудио недоступно. Добавьте файл заново; сохранённый текст можно скачать.');
  const requested=this.requestedDecoder;
   const prior=this.job(id);
   const route=import.meta.env.MODE==='test'&&this.decode&&!this.openStream?'full':'windowed';
   let existing=prior.decoderIdentity;
   if(existing?.route==='full'&&route==='windowed'){
    if(prior.windowPlan||prior.alignmentCheckpoint||prior.wordSpeakerStats)throw new CheckpointIntegrityError();
    existing={...existing,route:'windowed'};
   }
   const identity=resolveJobDecoder(existing,resumed,requested,route);
   this.activeDecoder=identity;
   this.patch(id,{decoderIdentity:identity});
   this.traceEvent(id,'decoder-selected','audio',{decoderKind:identity.kind,decoderRoute:identity.route});
   // Historical committed jobs without a fingerprint retain their old path.
   if(this.checkpointArtifacts&&identity.kind==='ffmpeg'&&(!resumed||this.job(id).sourceFingerprint)){
    this.set({operation:'Проверка идентичности аудио'});
    const fingerprint=await sourceFingerprint(file,this.abort!.signal);this.check();
    const previous=this.job(id).sourceFingerprint;
    if(previous&&(previous!==fingerprint||this.job(id).artifactContract!==ARTIFACT_CONTRACT))throw new CheckpointIntegrityError();
    this.patch(id,{sourceFingerprint:fingerprint,artifactContract:ARTIFACT_CONTRACT});
    checkpoints=new CheckpointManager(this.store,id,fingerprint,this.abort!.signal);
   }
   await this.persist(id);this.check();
   return file;
  });
  const audioStarted=Date.now(),decodeStarted=benchmarkNow();
  const audio=await pipeline.run('decode',async()=>{
   if(import.meta.env.MODE==='test'&&checkpoints&&this.activeDecoder?.route==='full'){
    const cached=await checkpoints.loadPcm(this.checkpointProfile(id));
    if(cached){this.confirmReusedAttempt(id,'full-decode');this.traceEvent(id,'checkpoint-artifact','checkpoint',{artifactStage:'pcm',artifactState:'reused'});return cached}
   }
   const decoded=await this.readAudio(id,file).finally(()=>this.perf(id,this.activeDecoder?.route==='windowed'?'streamOpen':'fullAudioPreparation',benchmarkNow()-decodeStarted));
   if(checkpoints&&decoded instanceof Float32Array){
    await checkpoints.savePcm(this.checkpointProfile(id),decoded);
    this.traceEvent(id,'checkpoint-artifact','checkpoint',{artifactStage:'pcm',artifactState:'saved'});
   }
   return decoded;
  });
  const session=audio instanceof Float32Array?undefined:this.newStreamSession(audio);
  let completed=false;
  try{await this.executeAudio(id,audio,audioStarted,decodeStarted,file,pipeline,session,checkpoints);completed=true}
  finally{
   try{await this.stopSpeakerOverlap();if(this.overlapTask&&(await this.overlapTask).blocked)throw new WorkerDisposalError()}
   finally{this.overlapTask=null;this.overlapAsrEndAt=null;this.set({speakerOverlap:undefined});if(session)this.closeStreamSession(id,session,completed?'finish':this.cancelled?'cancel':'error')}
  }
 }
 private checkpointProfile(id:string){
  // The pending #76 recovery PR pins a separate sample count for recovered PCM.
  const job=this.job(id) as Job&{fullFrameRecoveryExpectedSamples?:number};
  return decoderProfile(this.activeDecoder!,job.fullFrameRecoveryExpectedSamples);
 }
 private newStreamSession(raw:StreamedAudio,reads=new StreamReadQueue()):StreamSession{
  const audio:StreamedAudio={...raw,read:(...args)=>reads.run(()=>raw.read(...args))};
  return {audio,raw,reads,windows:0,rotations:0,closed:false};
 }
 private speakerSource(session:StreamSession){
  const length=session.audio.length;
  return {length,read:(start:number,end:number)=>session.reads.run(async()=>{
   this.check();if(session.closed)throw new CheckpointIntegrityError();
   const raw=session.raw;
   const pcm=await withActivityWatchdog(beat=>raw.read({start,end,first:start===0,last:end===length},undefined,beat,true),{
    signal:this.abort!.signal,timeoutMs:this.streamDecodeIdleMs,pollMs:Math.min(1000,Math.max(5,this.streamDecodeIdleMs/4)),
    onTimeout:()=>raw.close(),timeoutError:()=>new StreamDecodeStalledError('decode')
   });
   this.check();return pcm;
  },true)};
 }
 private closeStreamSession(id:string,session:StreamSession,reason:'rotation'|'recovery'|'finish'|'error'|'cancel'){
  if(session.closed)return;
  session.closed=true;
  const fields={decoderId:session.audio.decoderId,decoderWindows:session.windows,rotationCount:session.rotations,closeReason:reason,committedWindows:this.job(id).nextWindow,jsHeapBytes:traceHeapBytes()};
  try{session.audio.close()}
  catch(error){
   this.blockResources();
   this.traceEvent(id,'stream-session-close-error','audio',{...fields,errorKind:traceErrorKind(error),...pcmValidationFields(error),...ffmpegFailureFields(error)});
   // Do not open another decoder after a disposal failure. On terminal
   // cleanup retain the original job error or successfully committed text.
   if(reason==='rotation'||reason==='recovery')throw new WorkerDisposalError();
   return;
  }
  this.traceEvent(id,'stream-session-closed','audio',fields);
 }
 private async replaceStream(id:string,session:StreamSession,file:File,reason:'rotation'|'recovery'){
  const length=session.audio.length;
  this.closeStreamSession(id,session,reason);
  this.check();
  const opened=await this.openGuardedStream(file,this.abort!.signal);
  Object.assign(session,this.newStreamSession(opened,reason==='rotation'?session.reads:new StreamReadQueue()),{rotations:session.rotations});
  this.check();
  if(opened.length!==length)throw new Error('Длительность аудио изменилась после переоткрытия. Контрольная точка сохранена.');
 }
 private async rotateStreamIfNeeded(id:string,session:StreamSession,file:File,index:number,total:number,inspection=false){
  if(session.windows<this.streamRotateWindows)return;
  this.check();
  if(!inspection&&this.job(id).nextWindow!==index)throw new Error('Ротация разрешена только после сохранения предыдущего окна.');
  const fields={window:index+1,totalWindows:total,committedWindows:this.job(id).nextWindow};
  this.set({operation:(inspection?'Проверка аудио · ':'')+'Плановое обновление декодера'});
  const started=benchmarkNow();
  this.traceEvent(id,'stream-rotation-start','audio',{...fields,decoderId:session.audio.decoderId,decoderWindows:session.windows,rotationCount:session.rotations,jsHeapBytes:traceHeapBytes()});
  await this.persist(id);this.check();
  try{
   await session.reads.run(()=>this.replaceStream(id,session,file,'rotation'));
   session.rotations++;
   this.traceEvent(id,'stream-rotation-ready','audio',{...fields,decoderId:session.audio.decoderId,decoderWindows:0,rotationCount:session.rotations,elapsedMs:benchmarkNow()-started,jsHeapBytes:traceHeapBytes()});
   await this.persist(id);this.check();
  }catch(error){
   this.traceEvent(id,'stream-rotation-error','audio',{...fields,streamStage:'open',errorKind:traceErrorKind(error),rotationCount:session.rotations,elapsedMs:benchmarkNow()-started});
   throw error;
  }
 }
 private async readCheckedStreamWindow(id:string,audio:StreamedAudio,window:AudioWindow,index:number,total:number,inspection=false,attempt=1,part?:SplitPart){
  const fields={window:index+1,totalWindows:total,startSample:window.start,endSample:window.end,decoderId:audio.decoderId,attempt,committedWindows:this.job(id).nextWindow,...(part?{strategy:'split' as const,...part}:{strategy:'whole' as const})};
  const operation=(label:string)=>this.set({operation:(inspection?'Проверка аудио · ':'')+label+' · окно '+(index+1)+'/'+total+(part?' · часть '+part.part+'/'+part.totalParts:'')});
  const signal=this.abort!.signal;
  const decodeStarted=benchmarkNow();
  let streamStage:StreamStage='decode',accepting=true;
  let pendingTrace:Promise<void>|undefined,lastTraceWrite=benchmarkNow();
  operation('Декодирование');
  this.traceEvent(id,'stream-read-start','audio',{...fields,streamStage,jsHeapBytes:traceHeapBytes()});
  await this.persist(id);this.check();lastTraceWrite=benchmarkNow();
  let pcm:Float32Array;
  try{
   pcm=await withActivityWatchdog((heartbeat,beginStage)=>audio.read(window,async event=>{
    if(!accepting||signal.aborted)return;
    const {code,...detail}=event;
    if(code==='stream-read-end'||code==='stream-resample-end')heartbeat();
    if(!accepting||signal.aborted)return;
    if(code==='stream-resample-start'){
     beginStage(this.streamResampleIdleMs);
     if(!accepting||signal.aborted)return;
     streamStage='resample';operation('Преобразование в PCM 16 кГц');
    }
    if(!inspection&&typeof detail.elapsedMs==='number'){
     if(code==='stream-read-end')this.perf(id,'streamDecode',detail.elapsedMs);
     if(code==='stream-resample-end')this.perf(id,'streamResample',detail.elapsedMs);
    }
    this.traceEvent(id,code,'audio',{...fields,...detail,jsHeapBytes:traceHeapBytes()});
    if(shouldPersistStreamEvent(code,benchmarkNow(),lastTraceWrite,inspection)){
     pendingTrace=this.persist(id);await pendingTrace;lastTraceWrite=benchmarkNow();
    }else this.storageUi(id,'deferredMetadataWrites');
   },heartbeat,part!==undefined),{
    timeoutMs:this.streamDecodeIdleMs,
    pollMs:Math.min(1000,Math.max(5,Math.min(this.streamDecodeIdleMs,this.streamResampleIdleMs)/4)),
    signal,onTimeout:()=>{accepting=false;audio.close()},
    timeoutError:()=>new StreamDecodeStalledError(streamStage)
   });
  }catch(error){
   accepting=false;
   // An already-started metadata transaction must settle before another
   // attempt can write a newer snapshot. Storage failure is not retryable.
   if(pendingTrace)await pendingTrace;
   this.traceEvent(id,'window-error','audio',{...fields,streamStage:error instanceof AudioValidationError?'pcm-check':streamStage,elapsedMs:benchmarkNow()-decodeStarted,errorKind:traceErrorKind(error),...pcmValidationFields(error),...ffmpegFailureFields(error),jsHeapBytes:traceHeapBytes()});
   throw error;
  }finally{accepting=false}
  if(!inspection)this.bench(id,b=>addBenchmarkTiming(b,'decodeMs',benchmarkNow()-decodeStarted));
  if(!(pcm instanceof Float32Array)||pcm.length!==window.end-window.start){
   this.traceEvent(id,'window-error','audio',{...fields,streamStage:'decode',errorKind:'invalid-audio',pcmSamples:pcm?.length});
   throw new AudioValidationError(index+1,null,'invalid-window');
  }
  this.check();operation('Проверка PCM');
  this.traceEvent(id,'stream-pcm-check-start','audio',{...fields,streamStage:'pcm-check',pcmSamples:pcm.length});
  await this.persist(id);this.check();
  const validationStarted=benchmarkNow();
  let report:AudioInspectionReport;
  try{
   report=await withActivityWatchdog(heartbeat=>inspectDecodedPcm(pcm,{signal,onProgress:heartbeat,startSample:window.start,windowNumber:index+1,expectedSamples:window.end-window.start}),{
    timeoutMs:this.streamPcmIdleMs,pollMs:Math.min(1000,Math.max(5,this.streamPcmIdleMs/4)),
    signal,onTimeout:()=>audio.close(),timeoutError:()=>new StreamDecodeStalledError('pcm-check')
   });
  }catch(error){
   this.traceEvent(id,'window-error','audio',{...fields,streamStage:'pcm-check',elapsedMs:benchmarkNow()-validationStarted,errorKind:traceErrorKind(error),...pcmValidationFields(error),...ffmpegFailureFields(error)});
   throw error;
  }
  if(!inspection)this.bench(id,b=>addBenchmarkTiming(b,'pcmCheckMs',benchmarkNow()-validationStarted));
  this.traceEvent(id,'stream-pcm-check-end','audio',{...fields,streamStage:'pcm-check',elapsedMs:benchmarkNow()-validationStarted,pcmSamples:pcm.length,pcmQuality:report.quality});
  return {pcm,report};
 }
 // Split is an alternative read strategy, not six ASR attempts. The original
 // window is committed only after all parts have passed validation and ASR.
 private async readSplitStreamWindow(id:string,audio:StreamedAudio,window:AudioWindow,index:number,total:number,inspection=false){
  const length=window.end-window.start;
  const totalParts=Math.ceil(length/STREAM_SUBWINDOW_SAMPLES);
  const fields={window:index+1,totalWindows:total,startSample:window.start,endSample:window.end,committedWindows:this.job(id).nextWindow,attempt:inspection?1:2,decoderId:audio.decoderId,strategy:'split' as const,totalParts};
  const pcm=new Float32Array(length);
  this.traceEvent(id,'stream-split-start','audio',fields);await this.persist(id);this.check();
  for(let part=1;part<=totalParts;part++){
   this.check();
   const start=window.start+(part-1)*STREAM_SUBWINDOW_SAMPLES,end=Math.min(start+STREAM_SUBWINDOW_SAMPLES,window.end);
   const subwindow={start,end,first:window.first&&part===1,last:window.last&&part===totalParts};
   const result=await this.readCheckedStreamWindow(id,audio,subwindow,index,total,inspection,inspection?1:2,{part,totalParts});
   this.check();pcm.set(result.pcm,start-window.start);
   this.traceEvent(id,'stream-split-part-ready','audio',{...fields,startSample:start,endSample:end,part,pcmSamples:result.pcm.length});
   await this.persist(id);
  }
  this.check();this.set({operation:(inspection?'Проверка аудио · ':'')+'Проверка собранного PCM · окно '+(index+1)+'/'+total});
  const signal=this.abort!.signal;
  this.traceEvent(id,'stream-pcm-check-start','audio',{...fields,streamStage:'pcm-check',pcmSamples:pcm.length});
  await this.persist(id);this.check();
  const started=benchmarkNow();
  let report:AudioInspectionReport;
  try{
   report=await withActivityWatchdog(heartbeat=>inspectDecodedPcm(pcm,{signal,onProgress:heartbeat,startSample:window.start,windowNumber:index+1,expectedSamples:window.end-window.start}),{
    timeoutMs:this.streamPcmIdleMs,pollMs:Math.min(1000,Math.max(5,this.streamPcmIdleMs/4)),signal,
    onTimeout:()=>audio.close(),timeoutError:()=>new StreamDecodeStalledError('pcm-check')
   });
  }catch(error){
   this.traceEvent(id,'window-error','audio',{...fields,streamStage:'pcm-check',errorKind:traceErrorKind(error),...pcmValidationFields(error),...ffmpegFailureFields(error)});
   throw error;
  }
  this.check();if(!inspection)this.bench(id,b=>addBenchmarkTiming(b,'pcmCheckMs',benchmarkNow()-started));
  this.traceEvent(id,'stream-pcm-check-end','audio',{...fields,streamStage:'pcm-check',pcmSamples:pcm.length,elapsedMs:benchmarkNow()-started,pcmQuality:report.quality});
  this.traceEvent(id,'stream-split-ready','audio',{...fields,pcmSamples:pcm.length});
  await this.persist(id);this.check();
  return {pcm,report};
 }
 private async readRecoverableStreamWindow(id:string,session:StreamSession,file:File,window:AudioWindow,index:number,total:number,priorFailure?:{error:unknown}){
  const unit=index+1;
  const fields={window:unit,totalWindows:total,startSample:window.start,endSample:window.end,committedWindows:this.job(id).nextWindow};
  let attempt=this.reserveAttempt(id,'stream-window',unit),split=false;
  await this.persist(id);this.check();
  for(;;){
   this.check();
   try{
    if(priorFailure){const error=priorFailure.error;priorFailure=undefined;
     this.traceEvent(id,'window-error','audio',{...fields,attempt,decoderId:session.audio.decoderId,streamStage:error instanceof StreamDecodeStalledError?error.stage:error instanceof AudioValidationError?'pcm-check':'decode',errorKind:traceErrorKind(error),...pcmValidationFields(error),...ffmpegFailureFields(error)});
     throw error;
    }
    const result=split?await this.readSplitStreamWindow(id,session.audio,window,index,total):await this.readCheckedStreamWindow(id,session.audio,window,index,total,false,attempt);
    this.finishAttempt(id,'stream-window',unit);
    if(attempt>1)this.traceEvent(id,'stream-recovered','audio',{...fields,attempt,decoderId:session.audio.decoderId,strategy:split?'split':'whole',recoveryCount:this.job(id).streamRecovery?.totalRecoveries});
    return result;
   }catch(error){
    this.check();
    if(attempt>=MAX_ASR_WINDOW_ATTEMPTS||!isRetryableStreamError(error)){
     this.traceEvent(id,'stream-recovery-stop','audio',{...fields,attempt,decoderId:session.audio.decoderId,strategy:split?'split':'whole',streamStage:error instanceof StreamDecodeStalledError?error.stage:undefined,errorKind:traceErrorKind(error),...pcmValidationFields(error),...ffmpegFailureFields(error),recoveryCount:this.job(id).streamRecovery?.totalRecoveries??0});
     throw error;
    }
    // Choose ONE strategy for the single recovery. No third attempt.
    split=error instanceof StreamDecodeStalledError&&error.stage==='resample';
    attempt=this.reserveAttempt(id,'stream-window',unit);
    const budget=this.job(id).streamRecovery!;
    this.patch(id,{status:'Восстановление декодера · окно '+unit+'/'+total+' · попытка '+attempt+'/2'});
    this.set({operation:split?'Резервное декодирование частями':'Восстановление потокового декодера'});
    this.traceEvent(id,'stream-recovery-start','audio',{...fields,attempt,decoderId:session.audio.decoderId,strategy:split?'split':'whole',recoveryCount:budget.totalRecoveries,errorKind:traceErrorKind(error),...pcmValidationFields(error),...ffmpegFailureFields(error)});
    await this.persist(id);this.check();
    try{
     if(this.overlapManager)await this.stopSpeakerOverlap('перезапуск декодера');
     await this.replaceStream(id,session,file,'recovery');
     this.traceEvent(id,'stream-reopen-ready','audio',{...fields,attempt,decoderId:session.audio.decoderId,strategy:split?'split':'whole',recoveryCount:budget.totalRecoveries});
     await this.persist(id);this.check();
    }catch(openError){
     this.traceEvent(id,'stream-recovery-stop','audio',{...fields,attempt,streamStage:'open',errorKind:traceErrorKind(openError),...ffmpegFailureFields(openError),recoveryCount:budget.totalRecoveries});
     throw openError;
    }
   }
  }
 }
 private async compareBackends(id:string,audio:Float32Array|StreamedAudio,windows:AudioWindow[],params:JobParams){
  const comparison:BackendComparison={status:'running',samples:[],initializationMs:{}};
  const reference=new Map<number,string>();
  const save=async()=>{this.bench(id,b=>({...b,backendComparison:{...comparison,samples:[...comparison.samples],initializationMs:{...comparison.initializationMs}}}));await this.persist(id)};
  await save();
  this.patch(id,{stage:'recognizing',status:'Сравнение WASM / WebGPU',percent:null});
  try{
   for(const backend of ['wasm','webgpu'] as const satisfies readonly ComparedBackend[]){
    this.check();this.manager.releaseIdle();
    this.set({operation:'Сравнение: подготовка '+backend.toUpperCase()});
    const init=benchmarkNow();
    const prepared=await this.manager.prepare(params.model,{backend});this.check();
    if(prepared.backend!==backend)throw new Error('Не подтверждён backend сравнения.');
    comparison.initializationMs[backend]=benchmarkNow()-init;await save();
    for(let i=0;i<windows.length;i++){
     this.check();const w=windows[i];
     this.set({operation:'Сравнение '+backend.toUpperCase()+' '+(i+1)+'/4'});
     this.patch(id,{status:'Сравнение '+backend.toUpperCase()+' '+(i+1)+'/4',backend});
     const pcm=audio instanceof Float32Array?audio.slice(w.start,w.end):(await prepareStreamWindow(audio,w,i,this.abort!.signal,{decode:this.streamDecodeIdleMs,resample:this.streamResampleIdleMs,pcm:this.streamPcmIdleMs})).pcm,started=benchmarkNow();
     let result:TranscriptSegment[];
     try{result=await withActivityWatchdog(heartbeat=>{
      this.asrHeartbeat=heartbeat;
      return this.manager.transcribe(enhance(pcm.slice(),params.enhancement),false,()=>{},params.language);
     },{timeoutMs:this.asrIdleMs,pollMs:Math.min(1000,Math.max(5,this.asrIdleMs/4)),signal:this.abort!.signal,onTimeout:()=>this.manager.cancel()})}
     finally{this.asrHeartbeat=null}
     this.check();const ms=benchmarkNow()-started,text=comparisonText(result);
     if(backend==='wasm')reference.set(i,text);
     comparison.samples.push({backend,window:i+1,seconds:(w.end-w.start)/16000,ms,segments:result.length,...(backend==='webgpu'?{textMatches:text===reference.get(i)&&text.length>0}:{})});
     await save();
    }
   }
   comparison.status='complete';await save();
  }catch(error){comparison.status='failed';await save();throw error}
  finally{reference.clear();this.manager.releaseIdle()}
 }
 private async executeAudio(id:string,audio:Float32Array|StreamedAudio,audioStarted:number,decodeStarted:number,file:File,pipeline:JobPipeline,session?:StreamSession,checkpoints?:CheckpointManager){
  const streamed=!(audio instanceof Float32Array);
  // Speakers may transfer and detach full PCM; preserve immutable length.
  const pcmSamples=audio.length;
  await pipeline.run('pcm-gate',async()=>{
  this.check();
   if(this.job(id).decoderIdentity?.kind==='ffmpeg'&&(this.job(id).nextWindow>0||this.job(id).asrQueue)&&this.job(id).duration!==undefined&&Math.round(this.job(id).duration!*16000)!==audio.length)
    throw new Error('Длительность PCM не совпадает с сохранённой контрольной точкой. Добавьте аудио как новое задание.');
   const priorDuration=this.job(id).duration;
  const durationDeltaSamples=typeof priorDuration==='number'&&Number.isFinite(priorDuration)&&priorDuration>0&&Number.isSafeInteger(Math.round(priorDuration*16000))?audio.length-Math.round(priorDuration*16000):undefined;
  this.patch(id,{duration:audio.length/16000});
  this.bench(id,b=>addBenchmarkTiming(b,'decodeMs',benchmarkNow()-decodeStarted));
  this.traceEvent(id,'audio-ready','audio',{elapsedMs:Date.now()-audioStarted,pcmSamples:audio.length,decoderId:streamed?audio.decoderId:undefined,durationDeltaSamples});
  if(!streamed)await this.inspectPcm(id,audio,this.abort!.signal);this.check();
   return {mode:streamed?'windowed':'full',samples:audio.length};
  });
  const pinned=this.job(id).windowPlan;
  if(pinned!==undefined&&(!validateSpeechPlan(pinned,audio.length)||streamed||!checkpoints))throw new CheckpointIntegrityError();
  if(pinned&&audio instanceof Float32Array&&checkpoints&&
    (pinned.decoderProfile!==this.checkpointProfile(id)||pinned.pcmFingerprint!==await checkpoints.pcmInput(audio)))throw new CheckpointIntegrityError();
  this.check();
  const fullPcmReadyAt=streamed?undefined:Date.now();
  if(typeof location!=='undefined'&&new URLSearchParams(location.hash.slice(1)).get('backend-compare')==='1'){
   if(this.job(id).nextWindow!==0||pinned)throw new Error('Для сравнения добавьте новую запись.');
   const windows=audioWindows(audio.length,true);
   if(windows.length<4)throw new Error('Для сравнения необходимы как минимум четыре окна.');
   await this.compareBackends(id,audio,windows.slice(0,4),this.job(id).params);
   this.patch(id,{stage:'partial',status:'Сравнение WASM / WebGPU завершено. Скачайте JSON.',percent:null,queueOrder:undefined});
   await this.persist(id);return;
  }
  this.set({operation:'Подготовка модели'});
  const params={...this.job(id).params};
  const finalizationPending=this.job(id).finalizationPending===true;
  if(finalizationPending&&!this.job(id).asrComplete)throw new FinalQualityError();
  if(!this.job(id).asrComplete){
   let speech:VadReport|undefined;
   if(pinned)pipeline.skip({stage:'vad',reason:'segmentation-plan-pinned'});
   else if(!this.vadEnabled)pipeline.skip({stage:'vad',reason:'vad-disabled'});
   else if(!(audio instanceof Float32Array))pipeline.skip({stage:'vad',reason:'vad-streaming-unavailable'});
   else await pipeline.run('vad',()=>this.runVad(id,audio,checkpoints,report=>{speech=report}));
   const plan=await pipeline.run('segmentation',async()=>{
    let windows=pinned?.windows??audioWindows(audio.length,streamed);
    let selected=pinned;
    const current=this.job(id);
    // Adaptive plans only start before any durable ASR attempt. Never
    // reinterpret legacy nextWindow or an outstanding reserved operation.
    if(!pinned&&this.adaptiveSegmentation&&speech&&audio instanceof Float32Array&&checkpoints&&
      current.nextWindow===0&&!current.recoveryLedger?.operations.asr){
     const candidate=buildSpeechWindows(audio.length,speech);
     if(candidate.adjustedCuts>0){
      const p:SpeechWindowPlan={revision:1,contract:SEGMENTATION_CONTRACT,samples:audio.length,
       pcmFingerprint:await checkpoints.pcmInput(audio),decoderProfile:this.checkpointProfile(id),
       adjustedCuts:candidate.adjustedCuts,windows:candidate.windows};
      if(!validateSpeechPlan(p,audio.length))throw new CheckpointIntegrityError();
      // Publish immutable plan before any model initialization or dispatch.
      await this.commit(id,{windowPlan:p});this.check();selected=p;windows=p.windows;
     }
    }
    this.traceEvent(id,'segmentation-plan','audio',{segmentationMode:selected?'pause-aware':'fixed',totalWindows:windows.length,adjustedCuts:selected?.adjustedCuts??0});
    return {windows,initial:checkpointProgress(windows,this.job(id).nextWindow)};
   });
   await pipeline.run('asr',()=>this.runAsr(id,audio,file,params,plan,session,checkpoints,fullPcmReadyAt));
  }else{
   pipeline.skip({stage:'vad',reason:'asr-already-committed'});
   pipeline.skip({stage:'segmentation',reason:'asr-already-committed'});
   pipeline.skip({stage:'asr',reason:'asr-already-committed'});
  }
  if(finalizationPending){
   pipeline.skip({stage:'alignment',reason:'final-output-committed'});
   pipeline.skip({stage:'diarization',reason:'final-output-committed'});
   pipeline.skip({stage:'speaker-assignment',reason:'final-output-committed'});
  }else{
  if(this.job(id).alignmentCheckpoint&&(!(audio instanceof Float32Array)||!checkpoints))throw new CheckpointIntegrityError();
  if(!this.alignmentEnabled&&!this.job(id).alignmentCheckpoint)pipeline.skip({stage:'alignment',reason:'alignment-disabled'});
  else if(!(audio instanceof Float32Array))pipeline.skip({stage:'alignment',reason:'alignment-streaming-unavailable'});
  else if(!checkpoints)pipeline.skip({stage:'alignment',reason:'alignment-checkpoint-unavailable'});
  else await pipeline.run('alignment',()=>this.runAlignment(id,audio,checkpoints));
  const speakerJob=this.job(id),pinnedWords=speakerJob.wordSpeakerStats!==undefined;
  if(pinnedWords&&(!wordSpeakerSummary(speakerJob.wordSpeakerStats)||!speakerJob.alignmentCheckpoint||!params.diarize||!(audio instanceof Float32Array)||!checkpoints))throw new CheckpointIntegrityError();
  const useWords=pinnedWords||Boolean(this.wordSpeakerEnabled&&speakerJob.alignmentCheckpoint?.alignedWords&&checkpoints&&audio instanceof Float32Array);
  if(params.diarize){
   const turns=await pipeline.run('diarization',async()=>{
    if(!(audio instanceof Float32Array)){
     if(!session||session.closed)throw new CheckpointIntegrityError();
     return (await this.joinSpeakerOverlap(id))??this.runDiarization(id,this.speakerSource(session));
    }
    if(!checkpoints)return (await this.joinSpeakerOverlap(id))??this.runDiarization(id,audio);
    const inputs=[this.checkpointProfile(id),await checkpoints.pcmInput(audio),'speaker-engine-0.1.1-wasm-v1',...(params.clustering==='rust'?['rust-clustering-v1']:[]),...(this.manager.computeTrial&&!useWords?['d04-compute-fix-v2']:[])];
    // In word mode, keep the same global speaker clusters across explicit
    // resume; an independent pass cannot be assumed to share identities.
    // Legacy segment mode retains explicit rerun behavior.
    if(useWords||this.job(id).speakerSegments===undefined){
     const raw=await checkpoints.loadRaw('diarization',inputs);
     if(raw!==undefined){
      if(!Array.isArray(raw))throw new CheckpointIntegrityError();
      this.confirmReusedAttempt(id,'diarization');
      this.traceEvent(id,'checkpoint-artifact','checkpoint',{artifactStage:'diarization',artifactState:'reused'});
      return raw as SpeakerTurns;
     }
    }
    if(pinnedWords)throw new CheckpointIntegrityError();
    const result=(await this.joinSpeakerOverlap(id))??await this.runDiarization(id,audio);
    await checkpoints.saveRaw('diarization',inputs,result);
    this.traceEvent(id,'checkpoint-artifact','checkpoint',{artifactStage:'diarization',artifactState:'saved'});
    return result;
   });
   await pipeline.run('speaker-assignment',async()=>{
    let words:AlignmentReport|undefined;
    if(useWords){
     const j=this.job(id),a=j.alignmentCheckpoint;
     if(!checkpoints||!validateAlignmentCheckpoint(a))throw new CheckpointIntegrityError();
     const raw=await checkpoints.loadRaw('alignment',alignmentInputs(a));
     if(!validateAlignmentReport(raw,j.segments,a.samples,a.language)||!alignmentMatches(a,raw))throw new CheckpointIntegrityError();
     words=raw;
    }
    await this.runSpeakerAssignment(id,turns,pcmSamples/16000,words);
   });
  }else{
   const reason='speakers-disabled';
   pipeline.skip({stage:'diarization',reason});
   pipeline.skip({stage:'speaker-assignment',reason});
   this.patch(id,{finalizationPending:true,status:'Текст сохранён · итоговая проверка',percent:100});
  }
  }
  let final:FinalQualityReport|undefined;
  await pipeline.run('finalize',async()=>{
   this.set({operation:'Итоговая проверка сохранённых результатов'});
   const expected=pinned?.windows.length??this.job(id).windowPlan?.windows.length??Math.max(1,Math.ceil((pcmSamples-480000)/400000)+1);
   const report=inspectFinal(this.job(id),pcmSamples,expected);
   if(report.status==='blocked'){
    this.traceEvent(id,'final-quality','job',{finalQuality:report});
    this.patch(id,{finalQuality:report,finalizationPending:undefined});throw new FinalQualityError();
   }
   // Publish output (including the speaker table), then read it back from
   // IndexedDB. Do not equate an in-memory object with a durable result.
   await this.persist(id);this.check();
   const memory=this.job(id);
   try{
    const disk=await this.store.get(id,false);
    this.check();
    if(!disk||disk.finalizationPending!==true||disk.duration!==memory.duration||!sameFinalOutput(memory,disk)||
      JSON.stringify(disk.windowPlan)!==JSON.stringify(memory.windowPlan)||
      JSON.stringify(disk.alignmentCheckpoint)!==JSON.stringify(memory.alignmentCheckpoint))throw new Error('Final output mismatch');
   }catch(error){
    this.check();
    this.patch(id,{finalQuality:unverifiedReadback(report)});
    this.traceEvent(id,'final-readback-error','checkpoint',{errorKind:'storage',finalQuality:unverifiedReadback(report)});
    throw Object.assign(new Error('Не удалось подтвердить сохранённый итоговый результат. Не очищайте данные браузера.'),{code:'final-readback-failed',cause:error});
   }
   this.traceEvent(id,'final-quality','job',{finalQuality:report});
   this.traceEvent(id,'job-complete','job',{committedWindows:memory.nextWindow});
   const partial=params.diarize&&report.speakerState!=='complete';
   const status=partial?report.speakerState==='missing'?'Текст готов · спикеры отсутствуют':`Текст готов · без спикера: ${report.unknownSpeakerSegments} из ${report.outputSpeakerSegments}`:params.diarize?'Текст и спикеры готовы':'Текст готов';
   await this.commit(id,{finalQuality:report,finalizationPending:undefined,queueOrder:undefined,stage:partial?'partial':'done',status,percent:100,...(!partial?{failure:undefined}:{})});
   this.check();final=report;
  });
  await pipeline.run('export',async()=>{
   this.set({operation:'Формирование TXT'});
   const variant=final?safeExportVariant(final):null;
   if(!variant){
    this.set({notice:'Текст для автоматического скачивания отсутствует. Проверьте итоговый контроль.'});
    return 'manual';
   }
   // A browser download request is not proof of a saved file.
   try{await this.export(id,variant);this.set({notice:'Автоскачивание TXT запрошено. Если файл не появился, используйте кнопки справа от записи.'});return 'requested'}
   catch(error){this.set({notice:'Используйте ручное скачивание TXT. '+message(error)});return 'manual'}
  });
 }
 private async runAlignment(id:string,audio:Float32Array,checkpoints:CheckpointManager):Promise<'observed'|'fallback'|'reused'>{
  this.set({operation:'Forced Alignment · уточнение таймкодов'});
  const job=this.job(id),segments=job.segments,language=job.params.language,pinned=job.alignmentCheckpoint;
  if(!job.asrComplete)throw new CheckpointIntegrityError();
  if(pinned!==undefined&&!validateAlignmentCheckpoint(pinned))throw new CheckpointIntegrityError();
  if(segments.length>ALIGNMENT_MAX_SEGMENTS||segments.reduce((n,s)=>n+s.text.length,0)>4*1024*1024){
   if(pinned)throw new CheckpointIntegrityError();
   this.traceEvent(id,'alignment-fallback','asr',{errorKind:'other'});return 'fallback';
  }
  const key={language,samples:audio.length,decoderProfile:this.checkpointProfile(id),pcmFingerprint:await checkpoints.pcmInput(audio),transcriptFingerprint:await checkpoints.transcriptInput(segments)};
  if(pinned&&(pinned.segmentCount!==segments.length||JSON.stringify(alignmentInputs(pinned))!==JSON.stringify(alignmentInputs(key))))throw new CheckpointIntegrityError();
  const inputs=alignmentInputs(key),started=benchmarkNow();
  let raw=await checkpoints.loadRaw('alignment',inputs);
  const reused=raw!==undefined;
  if(!reused){
   if(pinned)throw new CheckpointIntegrityError();
   try{raw=await this.manager.alignSpeech(audio,segments,language,this.abort!.signal)}
   catch(error){
    this.check();this.abort!.signal.throwIfAborted();
    if(error instanceof WorkerDisposalError||this.manager.resourceBlocked)throw new WorkerDisposalError();
    this.traceEvent(id,'alignment-fallback','asr',{elapsedMs:benchmarkNow()-started,errorKind:traceErrorKind(error)});return 'fallback';
   }
   await checkpoints.saveRaw('alignment',inputs,raw);
   this.traceEvent(id,'checkpoint-artifact','checkpoint',{artifactStage:'alignment',artifactState:'saved'});
  }
  this.check();
  if(!validateAlignmentReport(raw,segments,audio.length,language)){
   if(pinned)throw new CheckpointIntegrityError();
   this.traceEvent(id,'alignment-fallback','asr',{elapsedMs:benchmarkNow()-started,errorKind:'inference'});return 'fallback';
  }
  if(pinned&&!alignmentMatches(pinned,raw))throw new CheckpointIntegrityError();
  const summary=alignmentSummary(raw);
  if(!pinned){
   const meta:AlignmentCheckpoint={revision:1,contract:ALIGNMENT_CONTRACT,...key,segmentCount:segments.length,alignedSegments:summary.alignedSegments,alignedWords:summary.alignedWords};
   await this.commit(id,{alignmentCheckpoint:meta});this.check();
  }
  if(reused)this.traceEvent(id,'checkpoint-artifact','checkpoint',{artifactStage:'alignment',artifactState:'reused'});
  this.traceEvent(id,'alignment-result','asr',{elapsedMs:benchmarkNow()-started,...summary});
  return reused?'reused':'observed';
 }
 private async runVad(id:string,audio:Float32Array,checkpoints?:CheckpointManager,onReport?:(report:VadReport)=>void):Promise<'observed'|'fallback'|'reused'>{
  this.set({operation:'VAD · обнаружение речевой активности'});
  // Storage/integrity errors are not an excuse to rerun inference.
  const inputs=checkpoints?[this.checkpointProfile(id),await checkpoints.pcmInput(audio),VAD_CONTRACT,SILERO_BLOB]:undefined;
  let raw=checkpoints&&inputs?await checkpoints.loadRaw('vad',inputs):undefined;
  const reused=raw!==undefined;
  const started=benchmarkNow();
  if(!reused){
   try{raw=await this.manager.detectSpeech(audio,this.abort!.signal)}
   catch(error){
    this.check();this.abort!.signal.throwIfAborted();
    if(error instanceof WorkerDisposalError||this.manager.resourceBlocked)throw new WorkerDisposalError();
    this.traceEvent(id,'vad-fallback','audio',{elapsedMs:benchmarkNow()-started,errorKind:traceErrorKind(error)});
    return 'fallback';
   }
   if(checkpoints&&inputs){await checkpoints.saveRaw('vad',inputs,raw);this.traceEvent(id,'checkpoint-artifact','checkpoint',{artifactStage:'vad',artifactState:'saved'})}
  }
  this.check();
  if(!validateVadReport(raw,audio.length)){
   // Preserve the returned map for diagnosis; never suppress audio based on it.
   this.traceEvent(id,'vad-fallback','audio',{elapsedMs:benchmarkNow()-started,errorKind:'inference'});
   return 'fallback';
  }
  if(reused)this.traceEvent(id,'checkpoint-artifact','checkpoint',{artifactStage:'vad',artifactState:'reused'});
  this.traceEvent(id,'vad-result','audio',{elapsedMs:benchmarkNow()-started,pcmSamples:raw.samples,vadFrames:raw.frames,vadSpeechSamples:raw.speechSamples,vadIntervals:raw.intervals.length});
  onReport?.(raw);
  return reused?'reused':'observed';
 }
 private async runAsr(id:string,audio:Float32Array|StreamedAudio,file:File,params:JobParams,plan:SpeechPlan,session?:StreamSession,checkpoints?:CheckpointManager,fullPcmReadyAt?:number){
  const streamed=!(audio instanceof Float32Array);
  const {windows,initial}=plan;
   this.manager.resourcePolicy=this.sampleAdaptiveBudget(id);
   const modelCapabilities=getModelCapabilities(params.model),hints=collectDeviceHints();
   // A GPU-capable model enters the common ASR resource policy before an
   // earlier CPU-only calibration can suppress its GPU lane. CPU fallback
   // remains available and is isolated to the current job.
   const preferred=modelCapabilities?.family==='gigaam'?undefined:
    modelCapabilities?.webgpu&&hints.webGpuApi===true?'webgpu':this.backendPolicy.preferred(params.model,params.language,this.resources.selected,hints,this.manager.targetWasmThreads??1);
   if(this.manager.active!==params.model||(preferred!==undefined&&this.manager.capabilities?.active!==preferred)||this.manager.needsWasmThreadRefresh?.()||this.manager.needsGpuPolicyRefresh?.()){
    this.traceEvent(id,'model-start','model');await this.persist(id);
    const modelStarted=Date.now(),modelMeasured=benchmarkNow();
    let prepared:Awaited<ReturnType<ModelManager['prepare']>>;
    try{
     try{prepared=preferred?await this.manager.prepare(params.model,{backend:preferred}):await this.manager.prepare(params.model)}
     catch(error){
      this.check();if(resourceFailure(error)||gpuFailureReason(error)==='resource')this.sampleAdaptiveBudget(id,true);
      if(!preferred||resourceFailure(error)&&preferred!=='webgpu')throw error;
      this.backendPolicy.invalidate(params.model,params.language,preferred);
      const gpuFailed=preferred==='webgpu'&&(gpuFailureReason(error)||this.manager.gpuBinding?.state==='failed'||this.manager.gpuChoice?.reason==='unavailable');
      if(gpuFailed){this.asrGpuDisabled=true;this.observeAsrResources(id,undefined,undefined,gpuFailureReason(error))}
      prepared=await this.manager.prepare(params.model,gpuFailed?{wasmOnly:true}:{}); // One bounded return to original engine auto policy.
     }
    }finally{
     this.bench(id,b=>addBenchmarkTiming(b,'modelInitMs',benchmarkNow()-modelMeasured));
    }
    this.check();this.set({backend:prepared.backend});
    this.traceEvent(id,'model-ready','model',{elapsedMs:Date.now()-modelStarted,backend:traceBackend(prepared.backend),gigaGpuProbe:this.manager.lastGigaGpuProbe});
   }
   this.observeAsrResources(id);
   this.set({operation:'Распознавание'});
   this.patch(id,{stage:'recognizing',status:checkpointLabel(initial),percent:initial.percent,backend:this.manager.capabilities?.active??this.state.backend});
   let previousAttemptEnd:number|undefined,previousInferenceMs=0;
   let webGpuReturnTried=false;
   const gigaGpu=params.model==='gigaam-v4-rnnt'&&this.manager.gigaGpu;
   const gigaTrialHash=typeof location==='undefined'?'':location.hash;
   const cappedLaneBudget=(mainBackend:string)=>capGigaLaneBudget(this.resources.asrLaneBudget(params.model,mainBackend,this.primaryGpuExplicit()),params.model,gigaTrialHash);
   if(this.manager.capabilities?.active==='wasm'&&(this.manager.gpuFallback||this.manager.gpuChoice?.reason==='unavailable'))this.asrGpuDisabled=true;
   let cpuWindows=0,retryInterval=1;
   const whisperPool=getModelCapabilities(params.model)?.family==='whisper';
   let allowPool=(whisperPool||getModelCapabilities(params.model)?.parallelWasm===true)&&Boolean(this.createRecoveryManager)&&(whisperPool||typeof this.manager.gigaGpu==='boolean');

   const decoderGuard=new DecoderStabilityGuard();
   let overlapGuard:SpeakerOverlapGuard|undefined;
   let speakerRestartPending=false,speakerRestartUsed=false;
   const restartSpeakers=async(nextWindow:number,health:ReturnType<typeof decoderHealth>=null)=>{
    if(!speakerRestartPending||nextWindow>=windows.length||this.recoveryManager||this.job(id).asrQueue||
     this.manager.capabilities?.active!=='webgpu'||this.resources.policy().effective!=='max')return;
    speakerRestartPending=false;speakerRestartUsed=true;
    overlapGuard=new SpeakerOverlapGuard(health);
    await this.startSpeakerOverlap(id,audio instanceof Float32Array?audio:this.speakerSource(session!),params,true);
   };
   const signal=this.abort!.signal;
   const requestedPrefetch=typeof location==='undefined'?null:new URLSearchParams(location.hash.slice(1)).get('pcm-prefetch');
   const newPipeline=()=>new AudioPipeline<PreparedStreamWindow>(signal,4);
   let pipeline=session?newPipeline():undefined;
   const payloadPool=new AsrPayloadPool();
   let asrWallBoundary:number|undefined;
   const doc=typeof document==='undefined'?undefined:document;
   const visibilityEvents:TraceEvent[]=[];
   let visibilityCount=0;
   const observeVisibility=()=>{
    if(!this.state.logging||!doc||visibilityCount>=64)return;
    visibilityCount++;
    visibilityEvents.push({at:Date.now(),code:'visibility-change',phase:'asr',visibility:doc.visibilityState});
   };
   const flushVisibility=()=>{
    if(!this.state.logging){visibilityEvents.length=0;return}
    if(!visibilityEvents.length)return;
    const trace=[...(this.job(id).trace??[]),...visibilityEvents.splice(0)].sort((a,b)=>a.at-b.at);
    this.patch(id,{trace:trace.slice(-MAX_TRACE_EVENTS)});
   };
   observeVisibility();doc?.addEventListener('visibilitychange',observeVisibility);
   try{
   const begin=this.job(id).asrQueue?await this.recoverGpuQueue(id,params,windows,audio,file,session,undefined,checkpoints):initial.completedWindows;
   windowsLoop:for(let index=begin;index<windows.length;index++){
    this.check();const window=windows[index];
    // Apply the chosen profile only before a new, uncommitted window.
    // WASM sessions are replaced only if their thread target changes.
    const policy=this.sampleAdaptiveBudget(id);this.manager.resourcePolicy=policy;
    if(!this.asrGpuDisabled&&this.manager.needsGpuPolicyRefresh?.()){
     await this.stopSpeakerOverlap('смена режима GPU');this.check();
     const prepared=await this.manager.prepare(params.model);this.check();
     this.set({backend:prepared.backend});this.patch(id,{backend:prepared.backend});
     this.traceEvent(id,'model-ready','model',{backend:traceBackend(prepared.backend)});
     if(prepared.backend==='wasm'&&this.manager.gpuFallback)this.asrGpuDisabled=true;
    }
    this.set({activeResourcePolicy:policy});
    if(this.overlapRetirementFailed||this.overlapManager?.resourceBlocked)throw new WorkerDisposalError();
    if(this.overlapManager&&(policy.effective!=='max'||policy.adaptiveBudget?.auxiliaryAllowed===false||this.manager.capabilities?.active!=='webgpu')){
     this.traceEvent(id,'speaker-overlap-stop','speaker',{overlapStopReason:'policy',window:index+1});await this.stopSpeakerOverlap('смена режима');this.check();
    }
    this.bench(id,b=>({...b,resources:observeWindowPolicy(b.resources,policy)}));
    const mainBackend=this.manager.capabilities?.active??this.state.backend;
    const previous=this.job(id).recoveryLedger?.operations.asr;
    const laneBudget=cappedLaneBudget(mainBackend);
    const auxiliaryLimit=this.asrCpuPoolDisabled?0:laneBudget.cpu+laneBudget.gpu;
    const poolReason:TraceEvent['poolReason']=!allowPool?'model-or-factory':
     !(policy.effective!=='eco'||(policy.requested==='eco'&&mainBackend==='webgpu'))?'mode':
     policy.adaptiveBudget?.auxiliaryAllowed===false?'adaptive-budget':auxiliaryLimit===0?'resource-budget':windows.length-index<2?'remaining-windows':previous&&!previous.done?'recovery':
     !(mainBackend==='webgpu'||!gigaGpu||this.asrGpuDisabled||retryInterval-cpuWindows>2)?'retry-interval':'allowed';
    this.traceEvent(id,'pool-admission','asr',{window:index+1,poolReason});
    this.observeAsrResources(id,undefined,undefined,undefined,poolReason==='allowed'?undefined:poolReason);
    if(poolReason==='allowed'){
     await pipeline?.dispose();pipeline=session?newPipeline():undefined;
     this.check();
     const limit=mainBackend==='wasm'&&gigaGpu&&!this.asrGpuDisabled?Math.min(windows.length,index+retryInterval-cpuWindows-1):windows.length;
     const count=Math.min(auxiliaryLimit,limit-index-1);
     const cpuLanes:('wasm'|'wasm2')[]=mainBackend==='webgpu'?['wasm','wasm2']:['wasm2'];
     const planned:Exclude<GigaLane,'webgpu'>[]=cpuLanes.slice(0,laneBudget.cpu);
     if(laneBudget.gpu)planned.push('webgpu2');
     if(whisperPool&&this.overlapManager){await this.stopSpeakerOverlap('параллельное распознавание Whisper');this.check();if(this.overlapRetirementFailed)throw new WorkerDisposalError()}
     const lanes:GigaLane[]=[mainBackend==='webgpu'?'webgpu':'wasm'];
     try{
      // Start one session at a time to bound simultaneous weight staging.
      this.traceEvent(id,'pool-admission','asr',{window:index+1,poolReason:'allowed',poolRequestedAuxiliaries:count});
      if(await this.manager.cached(params.model)){

       for(const lane of planned.slice(0,count)){
        this.check();if(this.sampleAdaptiveBudget(id).adaptiveBudget?.auxiliaryAllowed===false)break;
        const gpuLane=isGpuLane(lane);
        const currentBudget=cappedLaneBudget(mainBackend);
        if(gpuLane&&!currentBudget.gpu||!gpuLane&&currentBudget.cpu<=lanes.filter(l=>!isGpuLane(l)).length-(mainBackend==='wasm'?1:0))break;
        const auxiliary=this.createRecoveryManager!();
        this.gigaWorkers.set(lane,auxiliary);
        this.traceEvent(id,'pool-worker-state','asr',{poolLane:lane,poolWorkerState:'registered'});

        auxiliary.forceSingleWasmThread=!gpuLane;
        auxiliary.resourcePolicy=gpuLane?{...policy,targetWasmThreads:1}:policy;
        this.set({operation:'Подготовка '+(whisperPool?'Whisper':'GigaAM')+' · '+(gpuLane?'GPU 2':'CPU '+(lane==='wasm'?1:2))});
        try{
         const preference=policy.requested==='max'&&(this.manager.gpuBinding?.actualPreference??this.manager.gpuBinding?.preference)==='high-performance'?'high-performance':'low-power';
         const prepared=await auxiliary.prepare(params.model,gpuLane?{backend:'webgpu',auxiliaryGpuPreference:preference}:{wasmOnly:true});
         this.check();
         if(gpuLane?(prepared.backend!=='webgpu'||auxiliary.gpuBinding?.state!=='session-ready'||auxiliary.gpuBinding.binding!=='explicit-device'):prepared.backend!=='wasm'){
          if(!gpuLane){this.traceEvent(id,'pool-worker-state','asr',{poolLane:lane,poolWorkerState:'failed'});break}
          throw Object.assign(new Error('WebGPU unavailable'),{code:'gpu-unavailable'});
         }
         lanes.push(lane);
         if(gpuLane){this.gpuAuxReady=true;this.observeAsrResources(id)}
         this.traceEvent(id,'pool-worker-state','asr',{poolLane:lane,poolWorkerState:'ready'});
        }catch(error){
         this.check();if(resourceFailure(error)||gpuFailureReason(error)==='resource')this.sampleAdaptiveBudget(id,true);
         this.traceEvent(id,'pool-worker-state','asr',{poolLane:lane,poolWorkerState:'failed'});
         this.observeAsrResources(id,undefined,undefined,undefined,gpuLane?'auxiliary-gpu-init-failed':'auxiliary-init-failed');
         if(gpuLane){
          this.resources.disableAuxiliaryGpu();this.gpuAuxReady=false;
          auxiliary.cancel();this.gigaWorkers.delete(lane);
          this.traceEvent(id,'pool-worker-state','asr',{poolLane:lane,poolWorkerState:'cancel-requested'});
         }else this.asrCpuPoolDisabled=true;
         if(auxiliary.resourceBlocked){this.blockResources();throw new WorkerDisposalError()}
         this.set({notice:'Не удалось запустить дополнительный '+(gpuLane?'GPU':'CPU')+' Worker. Продолжаем с доступными устройствами.'});
         break;
        }
       }
      }else this.traceEvent(id,'pool-admission','asr',{window:index+1,poolReason:'cache-unavailable'});
      this.check();
      if(lanes.length>1){
       const pool:GigaPool={lanes,end:limit,canStart:()=>{

        const current=this.sampleAdaptiveBudget(id);
        const budget=cappedLaneBudget(mainBackend);
        const cpuCount=lanes.filter(l=>!isGpuLane(l)).length-(mainBackend==='wasm'?1:0);
        return !this.asrCpuPoolDisabled&&(!this.asrGpuDisabled||mainBackend==='wasm')&&budget.cpu>=cpuCount&&
          (!lanes.includes('webgpu2')||budget.gpu>=1)&&
          !(mainBackend==='webgpu'&&current.requested!==policy.requested);
       }};
       const cursor=await this.recoverGpuQueue(id,params,windows,audio,file,session,undefined,checkpoints,pool);
       if(mainBackend==='wasm')cpuWindows+=cursor-index;
       index=cursor-1;
      }else allowPool=false;
     }finally{
      let blocked=false;
      for(const [lane,auxiliary] of this.gigaWorkers){auxiliary.cancel();blocked||=auxiliary.resourceBlocked;if(lane!=='webgpu')this.traceEvent(id,'pool-worker-state','asr',{poolLane:lane,poolWorkerState:'cancel-requested'})}
      this.gigaWorkers.clear();this.gpuAuxReady=false;
      if(blocked){this.blockResources();throw new WorkerDisposalError()}
     }
     if(lanes.length>1){
      if(this.job(id).asrQueue){
       index=await this.recoverGpuQueue(id,params,windows,audio,file,session,undefined,checkpoints)-1;
       this.resources.restrictAfterRecovery();
      }
      previousAttemptEnd=undefined;asrWallBoundary=undefined;
      continue windowsLoop;
     }
    }
    if(this.manager.needsWasmThreadRefresh?.()){
     this.set({operation:'Настройка потоков WASM'});
     const started=benchmarkNow();
     this.traceEvent(id,'model-start','model',{backend:'wasm'});await this.persist(id);this.check();
     try{
      const prepared=await this.manager.prepare(params.model,{backend:'wasm'});this.check();
      this.set({backend:prepared.backend});this.patch(id,{backend:prepared.backend});
      this.traceEvent(id,'model-ready','model',{backend:traceBackend(prepared.backend),elapsedMs:benchmarkNow()-started});
     }finally{this.bench(id,b=>addBenchmarkTiming(b,'modelInitMs',benchmarkNow()-started))}
    }
    const pauseMs=boundaryPauseMs(policy,previousInferenceMs);
    if(pauseMs>0){
     const pauseStarted=benchmarkNow();
     try{await this.boundaryWait(pauseMs,this.abort!.signal)}finally{
      this.bench(id,b=>b.resources?{...b,resources:observeResourcePause(b.resources,benchmarkNow()-pauseStarted)}:b);
     }
     this.check();
    }
    if(session)await this.rotateStreamIfNeeded(id,session,file,index,windows.length);
    this.patch(id,{status:currentWindowLabel(windows,index)+' · backend: '+(this.manager.capabilities?.active??this.state.backend),percent:checkpointProgress(windows,index).percent});
    // Retry only the current uncommitted window. Previous windows must not
    // be appended again, and checkpoints remain unchanged until commit().
    this.traceEvent(id,'window-start','asr',{window:index+1,totalWindows:windows.length,startSample:window.start,endSample:window.end,pcmSamples:window.end-window.start,committedWindows:this.job(id).nextWindow,backend:traceBackend(this.manager.capabilities?.active??this.state.backend)});
    let pcm:Float32Array;
    const pcmRequested=benchmarkNow();
    let queuedAt:number|undefined,pcmReadyAt=fullPcmReadyAt,pcmWaitMs=0;
    const profile=checkpoints?this.checkpointProfile(id):undefined;
    // The first uncommitted window has no speculative reads yet. Later
    // windows keep the normal prefetch ordering and cannot jump the queue.
    const cachedWindow=checkpoints&&profile&&session&&index===initial.completedWindows?await checkpoints.loadWindow(profile,window.start,window.end):undefined;
    if(cachedWindow){
     const report=await inspectDecodedPcm(cachedWindow,{signal:this.abort!.signal,startSample:window.start,windowNumber:index+1,expectedSamples:window.end-window.start});
     pcm=cachedWindow;
     this.confirmReusedAttempt(id,'stream-window',index+1);
     this.traceEvent(id,'checkpoint-artifact','checkpoint',{artifactStage:'window-pcm',artifactState:'reused',window:index+1,pcmQuality:report.quality});
    }else if(session&&pipeline){
     const prefetched=await pipeline.take(index);this.check();
     if(prefetched){
      const waitMs=benchmarkNow()-pcmRequested;
      pcmWaitMs=waitMs;
      queuedAt=prefetched.queuedAt;
      this.perf(id,'prefetchWait',waitMs);
      this.bench(id,b=>{const prev=b.audioPipeline??emptyPipeline();return {...b,audioPipeline:{...prev,
       consumed:prev.consumed+(prefetched.result.ok?1:0),readyHits:prev.readyHits+(prefetched.ready&&prefetched.result.ok?1:0),
       failed:prev.failed+(prefetched.result.ok?0:1),waitMs:prev.waitMs+waitMs}}});
      if(prefetched.result.ok){
       const prepared=prefetched.result.value;
       if(prepared.decoderId!==session.audio.decoderId)throw new Error('Устаревший буфер декодера.');
       this.resources.observePrefetch(prefetched.ready,waitMs);
       this.reserveAttempt(id,'stream-window',index+1);
       await this.persist(id);this.check();
       pcm=prepared.pcm;
       this.finishAttempt(id,'stream-window',index+1);
       pcmReadyAt=prefetched.readyAt??undefined;
       const fields={window:index+1,totalWindows:windows.length,startSample:window.start,endSample:window.end,decoderId:prepared.decoderId,attempt:1,committedWindows:this.job(id).nextWindow,strategy:'whole' as const};
       this.traceEvent(id,'stream-read-start','audio',{...fields,streamStage:'decode'});
       for(const event of prepared.events){
        const {code,...detail}=event;
        this.traceEvent(id,code,'audio',{...fields,...detail});
        if(typeof detail.elapsedMs==='number'){
         if(code==='stream-read-end')this.perf(id,'streamDecode',detail.elapsedMs);
         if(code==='stream-resample-end')this.perf(id,'streamResample',detail.elapsedMs);
        }
       }
       this.traceEvent(id,'stream-pcm-check-start','audio',{...fields,streamStage:'pcm-check',pcmSamples:pcm.length});
       this.traceEvent(id,'stream-pcm-check-end','audio',{...fields,streamStage:'pcm-check',pcmSamples:pcm.length,elapsedMs:prepared.validationMs,pcmQuality:prepared.report.quality});
       this.bench(id,b=>{const prev=b.audioPipeline??emptyPipeline();return {...addBenchmarkTiming(addBenchmarkTiming(b,'decodeMs',prepared.decodeMs),'pcmCheckMs',prepared.validationMs),audioPipeline:{...prev,preparedMs:prev.preparedMs+prepared.decodeMs+prepared.validationMs}}});
      }else{
       // Retire all lookahead on decoder failure. Reserve recovery only now,
       // after the preceding ASR window has been durably committed.
       await pipeline.dispose();this.check();
       pcm=(await this.readRecoverableStreamWindow(id,session,file,window,index,windows.length,{error:prefetched.result.error})).pcm;
       // Recovery replaced the decoder. Restart bounded lookahead only after
       // the foreground read succeeds; no stale PCM crosses decoder identities.
       pipeline=newPipeline();
      }
     }else pcm=(await this.readRecoverableStreamWindow(id,session,file,window,index,windows.length)).pcm;
    }else if(audio instanceof Float32Array)pcm=audio.subarray(window.start,window.end);
    else throw new Error('Потоковый декодер недоступен.');
    if(streamed&&pcmReadyAt===undefined){pcmReadyAt=Date.now();pcmWaitMs=benchmarkNow()-pcmRequested}
    this.traceEvent(id,'window-pcm-ready','audio',{window:index+1,totalWindows:windows.length,queuedAt,pcmReadyAt,pcmWaitMs});
    if(checkpoints&&profile&&session&&!cachedWindow){
     await checkpoints.saveWindow(profile,window.start,window.end,pcm);
     this.traceEvent(id,'checkpoint-artifact','checkpoint',{artifactStage:'window-pcm',artifactState:'saved',window:index+1});
    }
    const rawInputs=checkpoints?[profile,window.start,window.end,await checkpoints.pcmInput(pcm),params.model,params.language,params.model.startsWith('gigaam-')?gigaEncoderContract(params.model,gigaTrialHash):'engine-0.1.1-transformers-4.3.1-asr-v1',...(params.enhancement&&params.enhancement!=='off'?['enhance-v1',params.enhancement]:[]),...(this.manager.computeTrial?['d04-compute-fix-v2']:[]),...(this.job(id).windowPlan?[SEGMENTATION_CONTRACT]:[])]:undefined;
    const raw=checkpoints&&rawInputs?await checkpoints.loadRaw('asr',rawInputs):undefined;
    this.set({operation:'Распознавание'});
    let result:TranscriptSegment[]|undefined=raw as TranscriptSegment[]|undefined,successfulAttemptMs=0;
    if(raw!==undefined)this.traceEvent(id,'checkpoint-artifact','checkpoint',{artifactStage:'asr',artifactState:'reused',window:index+1});
    let reservedAttempt:number|undefined;
    let recoverWebGpu=false;
    if(result===undefined)for(;;){
     this.check();
     const resumedAttempt=reservedAttempt===undefined;
     const attempt=reservedAttempt??this.reserveAttempt(id,'asr',index+1);
     reservedAttempt=undefined;
     this.traceEvent(id,'window-attempt','asr',{window:index+1,totalWindows:windows.length,attempt,backend:traceBackend(this.manager.capabilities?.active??this.state.backend)});
     // Start only read-only lookahead; it cannot commit or reserve retries.
     // Overlap preparation with the mandatory metadata transaction as well as ASR.
     let prefetchScheduledAt:number|undefined;
     if(attempt===1&&session&&pipeline&&!this.manager.forceSingleWasmThread){
      // Keep experiments inside the existing recovery and memory eligibility.
      const pcmTarget=policy.effective==='max'&&policy.targetPrefetchWindows>0
       ?requestedPrefetch==='4'?4:requestedPrefetch==='2'?2:policy.targetPrefetchWindows
       :policy.targetPrefetchWindows;
      // Never read beyond the next mandatory decoder rotation.
      const depth=Math.max(0,Math.min(pcmTarget,windows.length-index-1,this.streamRotateWindows-session.windows-1));
      const decoder=session.audio;
      const added=pipeline.fill(index+1,depth,(next,signal)=>prepareStreamWindow(decoder,windows[next],next,signal,{decode:this.streamDecodeIdleMs,resample:this.streamResampleIdleMs,pcm:this.streamPcmIdleMs}));
      if(added){
       prefetchScheduledAt=benchmarkNow();
       const queuedWindows=pipeline.size;
       this.bench(id,b=>{const prev=b.audioPipeline??emptyPipeline();return {...b,audioPipeline:{...prev,scheduled:prev.scheduled+added,peakQueued:Math.max(prev.peakQueued,queuedWindows)}}});
      }
     }
     // Save the in-flight window metadata before invoking the Worker.
     // A tab crash can then be diagnosed without claiming a committed result.
     flushVisibility();
     await this.timedMetadata(id);this.check();
     // A reservation that survived a reload is still consumed. A second
     // inference after interruption uses a fresh reduced-pressure Worker.
     if(resumedAttempt&&attempt>1){
      recoverWebGpu=(this.manager.capabilities?.active??this.state.backend)==='webgpu';
      this.manager.forceSingleWasmThread=true;this.resources.restrictAfterRecovery();
      const recoveryStarted=benchmarkNow();
      const prepared=await this.manager.recover(params.model,true).finally(()=>this.perf(id,'workerRecovery',benchmarkNow()-recoveryStarted));this.check();
      this.bench(id,b=>({...b,workerRecoveries:b.workerRecoveries+1}));
      this.set({backend:prepared.backend});this.patch(id,{backend:prepared.backend});
     }
     if(prefetchScheduledAt!==undefined){
      const leadMs=Math.max(0,benchmarkNow()-prefetchScheduledAt);
      this.bench(id,b=>{const prev=b.audioPipeline??emptyPipeline();return {...b,audioPipeline:{...prev,earlyDispatches:(prev.earlyDispatches??0)+1,preDispatchLeadMs:(prev.preDispatchLeadMs??0)+leadMs}}});
     }
     const worker=this.manager;
     const attemptBackend=worker.capabilities?.active??this.state.backend;
     const workerGeneration=worker.lifecycle?.generation;
     const attemptStarted=Date.now(),attemptMeasured=benchmarkNow();
     if(previousAttemptEnd!==undefined)this.perf(id,'betweenAsrAttempts',attemptMeasured-previousAttemptEnd);
     this.bench(id,b=>({...b,profiler:observeBackend(b.profiler??emptyPerformanceProfile(),attemptBackend,worker.requestedBackend),
      ...(attemptBackend==='wasm'&&worker.wasmThreadConfiguration?{wasmThreads:observeWasmThreads(b.wasmThreads,worker.wasmThreadConfiguration)}:{})}));
     let dispatched:Float32Array<ArrayBuffer>|undefined;
     try{
      try{
       result=await withActivityWatchdog(heartbeat=>{
        this.asrHeartbeat=heartbeat;
        const copyStarted=benchmarkNow();const {payload,reused}=payloadPool.acquire(pcm);dispatched=payload;
        this.perf(id,'pcmCopy',benchmarkNow()-copyStarted);
        this.bench(id,b=>({...b,memory:observePayload(b.memory,reused,payload.byteLength)}));
        this.traceEvent(id,'window-dispatch','asr',{window:index+1,totalWindows:windows.length,attempt,workerGeneration,backend:traceBackend(attemptBackend)});
        const dispatchStarted=benchmarkNow();
        asrWallBoundary??=dispatchStarted;
        this.markWindow(attemptBackend,index+1);
        try{return worker.transcribe(enhance(payload,params.enhancement),false,()=>{},params.language)}finally{this.perf(id,'asrHostDispatch',benchmarkNow()-dispatchStarted)}
       },{
        timeoutMs:this.asrIdleMs,pollMs:Math.min(1000,Math.max(5,this.asrIdleMs/4)),signal:this.abort!.signal,
        foregroundLimitMs:attemptBackend==='webgpu'?WEBGPU_WINDOW_LIMIT_MS:undefined,
        wallLimitMs:attemptBackend==='webgpu'?WEBGPU_WINDOW_WALL_LIMIT_MS:undefined,
        onTimeout:()=>worker.cancel()
       });
      }finally{
       this.markWindow(attemptBackend);
       previousAttemptEnd=benchmarkNow();
       this.asrHeartbeat=null;
      }
      this.check();this.patch(id,{error:undefined});
      if(dispatched&&payloadPool.retain(dispatched)==='detached')this.bench(id,b=>{const memory=b.memory??emptyMemoryObservations();return {...b,memory:{...memory,detachedPayloads:memory.detachedPayloads+1}}});
      dispatched=undefined;
      successfulAttemptMs=benchmarkNow()-attemptMeasured;
      const gpuProfile=worker.lastGpuProfile;
      if(gpuProfile)this.bench(id,b=>({...b,profiler:{...(b.profiler??emptyPerformanceProfile()),gpuProfile:mergeGpuProfile(b.profiler?.gpuProfile,gpuProfile.sample,index+1)}}));
      this.bench(id,b=>({...addBenchmarkTiming(b,'asrAttemptMs',successfulAttemptMs),attempts:b.attempts+1}));
      this.observeAsrResources(id,attemptBackend,'success');
       this.traceEvent(id,'window-result','asr',{window:index+1,totalWindows:windows.length,attempt,workerGeneration,elapsedMs:Date.now()-attemptStarted,segmentCount:Array.isArray(result)?result.length:undefined,backend:traceBackend(attemptBackend),gigaCompute:worker.lastGigaCompute});
      break;
     }catch(error){
      // A timed-out or rejected request may still own its dispatch buffer.
      // Never retain/reuse it; the original window remains intact for retry.
      payloadPool.clear();dispatched=undefined;
      const snapshot=worker.lastDecoderSnapshot;
      if(snapshot)this.bench(id,b=>({...b,profiler:{...(b.profiler??emptyPerformanceProfile()),
       gpuProfile:mergeGpuProfile(b.profiler?.gpuProfile,snapshot,index+1,attempt)}}));
      const elapsed=benchmarkNow()-attemptMeasured;
      this.bench(id,b=>({...addBenchmarkTiming(b,'asrAttemptMs',elapsed),attempts:b.attempts+1,failedAttempts:b.failedAttempts+1}));
      this.observeAsrResources(id,attemptBackend,'failure',attemptBackend==='webgpu'?gpuFailureReason(error):null);
       this.traceEvent(id,'window-error','asr',{window:index+1,totalWindows:windows.length,attempt,workerGeneration,elapsedMs:Date.now()-attemptStarted,errorKind:traceErrorKind(error),backend:traceBackend(attemptBackend)});
      this.check();
      if(this.overlapManager)this.traceEvent(id,'speaker-overlap-stop','speaker',{overlapStopReason:'asr-error',window:index+1});
      const interruptedSpeakers=Boolean(this.overlapManager);
      await this.stopSpeakerOverlap('восстановление Whisper');this.check();
      if(interruptedSpeakers&&!speakerRestartUsed&&this.state.speakerOverlap?.state==='fallback')speakerRestartPending=true;
      this.backendPolicy.invalidate(params.model,params.language,attemptBackend);
      if(this.manager.resourceBlocked)throw new WorkerDisposalError();
      if(!shouldRetryAsrWindow(error,attempt,attemptBackend))throw error;
      const errorKind=traceErrorKind(error);
      const deviceLost=typeof error==='object'&&error!==null&&'code' in error&&(error.code==='gpu-device-lost'||error.code==='webgpu-device-lost');
      const resourceError=resourceFailure(error);
      if(resourceError||gpuFailureReason(error)==='resource')this.sampleAdaptiveBudget(id,true);
      if(attemptBackend==='webgpu'&&gpuFailureReason(error))this.asrGpuDisabled=true;
      if(resourceError||errorKind==='worker'||deviceLost)this.resources.restrictAfterRecovery();
      if(attemptBackend==='webgpu'&&this.createRecoveryManager){
       await pipeline?.dispose();pipeline=session?newPipeline():undefined;
       this.patch(id,{error:message(error)});
       this.set({operation:'Восстановление окна · WASM + WebGPU'});
       index=await this.recoverGpuQueue(id,params,windows,audio,file,session,pcm,checkpoints)-1;
       decoderGuard.resetSequence();previousAttemptEnd=undefined;asrWallBoundary=undefined;
       await restartSpeakers(index+1);
       continue windowsLoop;
      }
      const next=this.reserveAttempt(id,'asr',index+1),wasmOnly=preferWasmAfterFailure(attemptBackend);
      reservedAttempt=next;
      recoverWebGpu=attemptBackend==='webgpu';
      // The retry itself always uses reduced compute pressure.
      if(wasmOnly)this.manager.forceSingleWasmThread=true;
      this.traceEvent(id,'window-retry','asr',{window:index+1,totalWindows:windows.length,attempt:next,backend:traceBackend(attemptBackend),recoveryReason:attemptBackend==='webgpu'?(gpuFailureReason(error)??errorKind):resourceError?'resource':errorKind});
      this.patch(id,{status:`Ошибка окна ${index+1}/${windows.length} · восстановление Worker · попытка ${next}/${MAX_ASR_WINDOW_ATTEMPTS} · ${checkpointLabel(checkpointProgress(windows,index))}`,error:message(error)});
      // Throw on failed reinit instead of silently continuing on an unknown
      // backend. Explicit cancellation aborts before starting another window.
      await this.persist(id);this.check();
      const recoveryStarted=benchmarkNow();
      const prepared=await this.manager.recover(params.model,wasmOnly).finally(()=>this.perf(id,'workerRecovery',benchmarkNow()-recoveryStarted));this.check();
      this.bench(id,b=>({...b,workerRecoveries:b.workerRecoveries+1}));
      this.set({backend:prepared.backend});
      this.patch(id,{backend:prepared.backend});
     }
    }
    if(result===undefined)throw new Error('Окно не вернуло результат распознавания.');
    // Outside Worker retry: a storage or validation failure must never
    // automatically repeat a successful inference.
    if(checkpoints&&rawInputs&&raw===undefined){
     await checkpoints.saveRaw('asr',rawInputs,result);
     this.traceEvent(id,'checkpoint-artifact','checkpoint',{artifactStage:'asr',artifactState:'saved',window:index+1});
    }
    this.check();
    const rawQuality=inspectRawAsr(result,pcm);
    if(rawQuality.invalidSegments>0){
     this.traceEvent(id,'asr-quality','asr',{window:index+1,totalWindows:windows.length,asrQuality:rawQuality,errorKind:'inference'});
     throw new AsrQualityError();
    }
    const owned=absoluteSegments(result,window),prior=this.job(id).segments;
    const quality=inspectOwnedAsr(rawQuality,owned,prior,pcm.length);
    this.traceEvent(id,'asr-quality','asr',{window:index+1,totalWindows:windows.length,asrQuality:quality});
    const asrQuality=addAsrQuality(this.job(id).asrQuality,quality);
    const segments=[...prior,...owned];
    const after=checkpointProgress(windows,index+1);
    if(streamed){
     this.set({operation:'Сохранение контрольной точки'});
     this.traceEvent(id,'checkpoint-start','checkpoint',{window:index+1,totalWindows:windows.length,committedWindows:this.job(id).nextWindow});
     // This marker travels in the atomic checkpoint transaction below.
     // The previous durable in-flight attempt remains available on crash.
     this.storageUi(id,'deferredMetadataWrites');this.check();
    }
    flushVisibility();
    const checkpointStarted=benchmarkNow();
    const ledger=this.job(id).recoveryLedger;
    const record=ledger?.operations.asr;
    const recoveryLedger=ledger&&record?.unit===index+1&&!record.done?finishOperation(ledger,'asr',index+1):ledger;
    await this.commit(id,{segments,nextWindow:index+1,percent:after.percent,status:checkpointLabel(after),recoveryLedger,asrQuality},segments);
    if(checkpoints&&profile&&session){
     try{await checkpoints.discardWindow(profile,window.start,window.end)}
     catch{this.traceEvent(id,'checkpoint-artifact','checkpoint',{artifactStage:'window-pcm',artifactState:'cleanup-failed',window:index+1,errorKind:'storage'})}
    }
    if(session)session.windows++;
    const committedAt=benchmarkNow(),checkpointMs=committedAt-checkpointStarted;
    const uniqueAudioSeconds=(window.end-(index===0?window.start:windows[index-1].end))/16000;
    const wallDeltaMs=asrWallBoundary===undefined?undefined:committedAt-asrWallBoundary;
    asrWallBoundary=committedAt;
    this.bench(id,b=>recordWindowCommit(b,index+1,successfulAttemptMs,checkpointMs,uniqueAudioSeconds,wallDeltaMs));
    previousInferenceMs=successfulAttemptMs;
    this.traceEvent(id,'checkpoint-committed','checkpoint',{window:index+1,totalWindows:windows.length,committedWindows:index+1,elapsedMs:checkpointMs});
    this.check();
    // Only switch after a durable commit. Space out probes on machines without WebGPU.
    const onCpu=(this.manager.capabilities?.active??this.state.backend)==='wasm';
    if(!onCpu){cpuWindows=0;retryInterval=1}
    const retryGiga=!this.asrGpuDisabled&&gigaGpu&&onCpu&&++cpuWindows>=retryInterval&&index+1<windows.length;
    // Keep the working CPU session if weights cannot be reopened locally.
    const canReturn=retryGiga&&await this.manager.cached(params.model);
    this.check();
    const retryOther=!this.asrGpuDisabled&&getModelCapabilities(params.model)?.family!=='gigaam'&&recoverWebGpu&&!webGpuReturnTried;
    if(canReturn||(index+1<windows.length&&retryOther)){
     webGpuReturnTried=true;
     cpuWindows=0;
     const fields={window:index+1,totalWindows:windows.length,committedWindows:index+1};
     this.set({operation:'Восстановление WebGPU'});
     const recoveryStarted=benchmarkNow();
     let backend:string;
     try{
      try{
       const prepared=await this.manager.prepare(params.model,{backend:'webgpu'});this.check();
       if(prepared.backend!=='webgpu'&&!(gigaGpu&&prepared.backend==='wasm'))throw new Error('WebGPU не восстановлен.');
       backend=prepared.backend;
       this.manager.forceSingleWasmThread=false;
       if(backend==='webgpu')this.traceEvent(id,'asr-webgpu-return-ready','model',{...fields,backend:'webgpu',elapsedMs:benchmarkNow()-recoveryStarted});
       else this.traceEvent(id,'asr-webgpu-return-fallback','model',{...fields,backend:'webgpu',elapsedMs:benchmarkNow()-recoveryStarted});
      }catch(error){
       this.check();
       if(this.manager.resourceBlocked)throw new WorkerDisposalError();
       this.traceEvent(id,'asr-webgpu-return-fallback','model',{...fields,backend:'webgpu',errorKind:traceErrorKind(error),elapsedMs:benchmarkNow()-recoveryStarted});
       const prepared=await this.manager.recover(params.model,true);this.check();
       backend=prepared.backend;
      }
     }finally{this.perf(id,'workerRecovery',benchmarkNow()-recoveryStarted)}
     this.bench(id,b=>({...b,workerRecoveries:b.workerRecoveries+1}));
     retryInterval=backend==='wasm'?Math.min(16,retryInterval*2):1;
     this.set({backend,operation:'Распознавание'});this.patch(id,{backend});
     decoderGuard.resetSequence();
     previousAttemptEnd=undefined;
     await this.persist(id);this.check();
    }
    // Only successful, durable windows may trigger a proactive restart.
    // The last profile belongs to this completed attempt; missing data
    // breaks the consecutive-window sequence. Never replay committed audio.
    const health=!recoverWebGpu&&policy.effective==='max'&&executionProfile(this.resources.selected)==='max'&&this.manager.capabilities?.active==='webgpu'&&!this.manager.forceSingleWasmThread
     ?decoderHealth(this.manager.lastGpuProfile?.sample?.engine?.decoderTrace):null;
    // Launch only after the first durable window and model initialization.
    // Use this completed window as the pre-overlap latency reference.
    if(!recoverWebGpu&&index===0&&windows.length>1&&initial.completedWindows===0){
     overlapGuard=new SpeakerOverlapGuard(health);
     await this.startSpeakerOverlap(id,audio instanceof Float32Array?audio:this.speakerSource(session!),params);
    }else if(this.overlapManager&&overlapGuard?.observe(health)&&index+1<windows.length){
     this.traceEvent(id,'speaker-overlap-stop','speaker',{overlapStopReason:'decoder-slowdown',window:index+1,decoderMedianMs:health?.medianMs});
     await this.stopSpeakerOverlap('замедление Whisper');this.check();
    }
    const restart=decoderGuard.observe(health,windows.length-index-1);
    if(restart&&health){
     const fields={window:index+1,totalWindows:windows.length,committedWindows:index+1,backend:'webgpu' as const,decoderMedianMs:health.medianMs,decoderSlowFraction:health.slowFraction,decoderSteadyCalls:health.calls};
     this.traceEvent(id,'decoder-slow-sustained','asr',fields);
     await this.persist(id);this.check();
     const recoveryStarted=benchmarkNow();
     try{
      if(this.overlapManager)this.traceEvent(id,'speaker-overlap-stop','speaker',{overlapStopReason:'asr-restart',window:index+1});
      await this.stopSpeakerOverlap('перезапуск WebGPU');this.check();
      const prepared=await this.manager.restartSlowWebGpu(params.model);
      this.check();
      if(prepared){
       this.bench(id,b=>({...b,workerRecoveries:b.workerRecoveries+1}));
       this.set({backend:prepared.backend});
       this.patch(id,{backend:prepared.backend});
       this.traceEvent(id,'decoder-speed-restart-ready','asr',{...fields,elapsedMs:benchmarkNow()-recoveryStarted});
      }else this.traceEvent(id,'decoder-speed-restart-skipped','asr',{...fields,elapsedMs:benchmarkNow()-recoveryStarted});
     }catch(error){
      this.traceEvent(id,'decoder-speed-restart-error','asr',{...fields,elapsedMs:benchmarkNow()-recoveryStarted,errorKind:traceErrorKind(error)});
      throw error; // Already committed text remains available for resume.
     }finally{this.perf(id,'workerRecovery',benchmarkNow()-recoveryStarted)}
     decoderGuard.resetSequence();
     previousAttemptEnd=undefined; // Restart cost is accounted separately.
     await this.persist(id);this.check();
    }
    await restartSpeakers(index+1,restart||recoverWebGpu?null:health);
   }}finally{
    const worker=this.recoveryManager;
    this.recoveryManager=null;
    if(worker){worker.cancel();if(worker.resourceBlocked)this.blockResources()}

    doc?.removeEventListener('visibilitychange',observeVisibility);
    flushVisibility();
    payloadPool.clear();await pipeline?.dispose();
   }
   // All windows may be valid even when no speech is recognized. Final QA
   // records empty-text and suppresses the automatic empty download.
   if(this.overlapTask)this.overlapAsrEndAt=benchmarkNow();
   await this.commit(id,{asrComplete:true,percent:100,status:'Текст готов и сохранён'});this.check();
 }
 private async recoverGpuQueue(id:string,params:JobParams,windows:AudioWindow[],audio:Float32Array|StreamedAudio,file:File,session?:StreamSession,firstPcm?:Float32Array,checkpoints?:CheckpointManager,pool?:GigaPool){
  const first=this.job(id).nextWindow,signal=this.abort!.signal;
  // In a constrained recovery, retire the failed GPU and reuse the primary
  // WASM session rather than staging a second model beside it.
  if(!pool&&this.sampleAdaptiveBudget(id).adaptiveBudget?.auxiliaryAllowed===false)this.asrGpuDisabled=true;
  let gpuReady=pool?.lanes.includes('webgpu')??(this.asrCpuPoolDisabled&&!this.asrGpuDisabled&&this.manager.capabilities?.active==='webgpu');
  // A v4 initialization may already have returned a working WASM session.
  // Avoid a second full reload when lookahead and queue exit both need a backend.
  const cpuOnly=this.asrGpuDisabled||getModelCapabilities(params.model)?.family==='gigaam'&&(!getModelCapabilities(params.model)?.webgpu||this.manager.gigaGpu===false);
  let cpuReady=(cpuOnly||this.asrCpuPoolDisabled||Boolean(pool&&!pool.lanes.includes('webgpu')))&&this.manager.capabilities?.active==='wasm';
  const createWasm=this.createRecoveryManager??(()=>new ModelManager());
  const totalWindows=windows.length;
  const ensureMainCpu=async()=>{
   if(cpuReady)return;
   this.manager.forceSingleWasmThread=true;
   const prepared=await this.manager.recover(params.model,true);this.check();
   if(prepared.backend!=='wasm')throw new Error('Резервный WASM не инициализирован.');
   cpuReady=true;gpuReady=false;
   this.set({backend:'wasm'});this.patch(id,{backend:'wasm'});
  };
  if(!pool&&this.asrGpuDisabled)await ensureMainCpu();
  const ensureGpu=async()=>{
   if(this.asrGpuDisabled)throw Object.assign(new Error('WebGPU unavailable'),{code:'gpu-unavailable'});
   if(!gpuReady){
    this.manager.forceSingleWasmThread=false;
    const started=benchmarkNow();
    const prepared=await this.manager.recover(params.model,false,'webgpu');
    this.check();
    this.traceEvent(id,'model-ready','model',{backend:traceBackend(prepared.backend),elapsedMs:benchmarkNow()-started,
     modelCacheBefore:prepared.cachedBefore,modelCacheAfter:prepared.cached,modelHttpRequests:prepared.httpRequests});
    cpuReady=getModelCapabilities(params.model)?.family==='gigaam'&&prepared.backend==='wasm';
    if(prepared.backend!=='webgpu')throw new Error('WebGPU не восстановлен.');
    gpuReady=true;
   }
  };
  let lastCommit:number|undefined;
  // One bounded speculative PCM buffer, owned by this pool only. It never
  // mutates the ledger or storage and cannot cross a decoder rotation.
  type PoolPrepared={ok:true;value:PreparedStreamWindow}|{ok:false;error:unknown};
  let lookahead:{index:number;queuedAt:number;readyAt?:number;task:Promise<PoolPrepared>}|undefined;
  const prefetch=(i:number)=>{
   if(!session||lookahead||session.closed||session.windows>=this.streamRotateWindows||!this.resources.poolPrefetchAllowed())return;
   const decoder=session.audio;
   const entry={index:i,queuedAt:Date.now(),readyAt:undefined as number|undefined,task:prepareStreamWindow(decoder,windows[i],i,signal,{decode:this.streamDecodeIdleMs,resample:this.streamResampleIdleMs,pcm:this.streamPcmIdleMs}).then(
    value=>({ok:true,value} as const),error=>({ok:false,error} as const))};
   lookahead=entry;
   void entry.task.then(()=>{entry.readyAt=Date.now()});
   this.bench(id,b=>{const prev=b.audioPipeline??emptyPipeline();return {...b,audioPipeline:{...prev,scheduled:prev.scheduled+1,peakQueued:Math.max(prev.peakQueued,1)}}});
  };
  const settleLookahead=async()=>{await lookahead?.task;lookahead=undefined};
  const host:QueueHost={
   windows,first,prior:this.job(id).asrQueue,check:()=>this.check(),
   canAhead:async i=>{
    if(cpuOnly||cpuReady||this.asrGpuDisabled||this.asrCpuPoolDisabled||this.resources.policy().adaptiveBudget?.auxiliaryAllowed===false)return false;
    try{await ensureGpu();return true}
    catch(error){
     this.check();if(this.manager.resourceBlocked)throw new WorkerDisposalError();
     if(gpuFailureReason(error)==='resource')this.sampleAdaptiveBudget(id,true);
     if(gpuFailureReason(error)){this.asrGpuDisabled=true;this.resources.restrictAfterRecovery();this.observeAsrResources(id,undefined,undefined,gpuFailureReason(error))}
     this.traceEvent(id,'asr-lookahead-error','asr',{window:i+1,totalWindows,backend:'webgpu',errorKind:traceErrorKind(error),recoveryReason:gpuFailureReason(error)??undefined});
     return false;
    }
   },
   read:async i=>{
    if(i===first&&firstPcm)return firstPcm;
    const w=windows[i];
    if(audio instanceof Float32Array)return audio.subarray(w.start,w.end);
    if(!session)throw new CheckpointIntegrityError();
    if(session.windows>=this.streamRotateWindows)await this.replaceStream(id,session,file,'rotation');
    if(lookahead?.index===i){
     const entry=lookahead;lookahead=undefined;
     const started=benchmarkNow(),ready=entry.readyAt!==undefined;
     const prepared=await entry.task;this.check();
     const waitMs=benchmarkNow()-started;
     this.bench(id,b=>{const prev=b.audioPipeline??emptyPipeline();return {...b,audioPipeline:{...prev,consumed:prev.consumed+(prepared.ok?1:0),readyHits:prev.readyHits+(ready&&prepared.ok?1:0),failed:prev.failed+(prepared.ok?0:1),waitMs:prev.waitMs+waitMs}}});
     this.perf(id,'prefetchWait',waitMs);
     if(prepared.ok){
      const value=prepared.value;
      if(value.decoderId!==session.audio.decoderId)throw new CheckpointIntegrityError();
      this.resources.observePrefetch(ready,waitMs);
      this.reserveAttempt(id,'stream-window',i+1);await this.persist(id);this.check();
      this.finishAttempt(id,'stream-window',i+1);
      const fields={window:i+1,totalWindows,startSample:w.start,endSample:w.end,decoderId:value.decoderId,attempt:1,committedWindows:this.job(id).nextWindow,strategy:'whole' as const};
      this.traceEvent(id,'stream-read-start','audio',{...fields,streamStage:'decode',queuedAt:entry.queuedAt});
      for(const event of value.events){const {code,...detail}=event;this.traceEvent(id,code,'audio',{...fields,...detail})}
      this.traceEvent(id,'stream-pcm-check-start','audio',{...fields,streamStage:'pcm-check',pcmSamples:value.pcm.length});
      this.traceEvent(id,'stream-pcm-check-end','audio',{...fields,streamStage:'pcm-check',pcmSamples:value.pcm.length,elapsedMs:value.validationMs,pcmQuality:value.report.quality});
      this.traceEvent(id,'window-pcm-ready','audio',{window:i+1,totalWindows,queuedAt:entry.queuedAt,pcmReadyAt:entry.readyAt,pcmWaitMs:waitMs});
      this.bench(id,b=>{const prev=b.audioPipeline??emptyPipeline();return {...addBenchmarkTiming(addBenchmarkTiming(b,'decodeMs',value.decodeMs),'pcmCheckMs',value.validationMs),audioPipeline:{...prev,preparedMs:prev.preparedMs+value.decodeMs+value.validationMs}}});
      session.windows++;return value.pcm;
     }
     const {pcm}=await this.readRecoverableStreamWindow(id,session,file,w,i,totalWindows,{error:prepared.error});
     session.windows++;return pcm;
    }
    const requested=benchmarkNow();
    const {pcm}=pool?await this.readRecoverableStreamWindow(id,session,file,w,i,totalWindows)
     :await this.readCheckedStreamWindow(id,session.audio,w,i,totalWindows);
    if(pool)this.traceEvent(id,'window-pcm-ready','audio',{window:i+1,totalWindows,pcmReadyAt:Date.now(),pcmWaitMs:benchmarkNow()-requested});
    session.windows++;
    return pcm;
   },
   save:async asrQueue=>{
    const ready=Object.values(asrQueue).filter(r=>r.result).length;
    const count=this.job(id).nextWindow+ready;
    this.patch(id,{asrQueue,status:'Сохранено окон '+count+' из '+totalWindows,percent:100*count/totalWindows});
    await this.persist(id);
   },
   publish:async(i,result,remaining)=>{
    const job=this.job(id),w=windows[i];
    const quality=inspectOwnedAsr(result.quality,result.segments,job.segments,w.end-w.start);
    const segments=[...job.segments,...result.segments];
    const ledger=job.recoveryLedger;
    const recoveryLedger=ledger&&reconcileCommitted(ledger,i+1);
    const after=checkpointProgress(windows,i+1);
    const started=benchmarkNow();
    await this.commit(id,{asrQueue:Object.keys(remaining).length?remaining:undefined,
     nextWindow:i+1,segments,recoveryLedger,error:undefined,percent:after.percent,status:checkpointLabel(after),
     asrQuality:addAsrQuality(job.asrQuality,quality)},segments);
    const now=benchmarkNow(),ms=now-started;
    const delta=pool&&lastCommit!==undefined?now-lastCommit:undefined;
    lastCommit=now;
    this.bench(id,b=>recordWindowCommit(b,i+1,result.elapsedMs,ms,(w.end-(i?windows[i-1].end:0))/16000,delta));
    if(pool)this.traceEvent(id,'asr-quality','asr',{window:i+1,totalWindows,asrQuality:quality});
    if(!pool&&i!==first)this.traceEvent(id,'asr-lookahead-reused','asr',{window:i+1,totalWindows});
    this.traceEvent(id,'checkpoint-committed','checkpoint',{window:i+1,totalWindows,committedWindows:i+1,elapsedMs:ms});
    if(session&&checkpoints&&i===first)try{await checkpoints.discardWindow(this.checkpointProfile(id),w.start,w.end)}catch{this.traceEvent(id,'checkpoint-artifact','checkpoint',{artifactStage:'window-pcm',artifactState:'cleanup-failed',window:i+1})}
    this.check();
   },
   infer:async(i,pcm,attempt,ahead,lane)=>{
    if(!lane&&this.asrGpuDisabled)await ensureMainCpu();
    const wasm=lane?!isGpuLane(lane):this.asrGpuDisabled||cpuOnly||cpuReady||(!this.asrCpuPoolDisabled||!gpuReady)&&attempt%2===0,backend=wasm?'wasm':'webgpu';
    const fields={window:i+1,totalWindows,attempt,backend,...(lane&&lane!=='webgpu'?{poolLane:lane}:{})} as const;
    const reuseMainCpu=!lane&&wasm&&cpuReady;
    const worker=lane?this.gigaWorkers.get(lane)??this.manager:wasm&&!reuseMainCpu?createWasm():this.manager;
    if(wasm&&!lane&&!reuseMainCpu)this.recoveryManager=worker;
    let started:number|undefined;
    try{
     if(attempt>1)this.traceEvent(id,'window-retry','asr',fields);
     this.traceEvent(id,'window-attempt','asr',fields);
     this.set({operation:(ahead?'Опережающее распознавание':'Распознавание')+' · окно '+(i+1)+'/'+totalWindows+' · '+backend+' · '+attempt+'/4'});
     if(wasm&&!lane&&!reuseMainCpu){
      worker.forceSingleWasmThread=true;worker.resourcePolicy=this.resources.policy();
      const modelStarted=benchmarkNow();
      const prepared=await worker.prepare(params.model,{wasmOnly:true,recovery:true});
      this.check();
      this.traceEvent(id,'model-ready','model',{window:i+1,backend:traceBackend(prepared.backend),elapsedMs:benchmarkNow()-modelStarted,
       modelCacheBefore:prepared.cachedBefore,modelCacheAfter:prepared.cached,modelHttpRequests:prepared.httpRequests});
      if(prepared.backend!=='wasm')throw new Error('Резервный WASM не инициализирован.');
      this.bench(id,b=>({...b,workerRecoveries:b.workerRecoveries+1}));
     }else if(!wasm&&worker===this.manager)await ensureGpu();
     this.check();
     this.traceEvent(id,ahead?'asr-lookahead-dispatch':'window-dispatch','asr',fields);
     this.bench(id,b=>({...b,profiler:observeBackend(b.profiler??emptyPerformanceProfile(),backend,backend),
      ...(wasm&&worker.wasmThreadConfiguration?{wasmThreads:observeWasmThreads(b.wasmThreads,worker.wasmThreadConfiguration)}:{})}));
     started=benchmarkNow();
     const segments=await withActivityWatchdog(heartbeat=>{
      this.markWindow(lane??backend,i+1);
      if(worker===this.manager)this.asrHeartbeat=heartbeat;else worker.onProgress=heartbeat;
      return worker.transcribe(enhance(pcm.slice(),params.enhancement),false,()=>{},params.language);
     },{signal,timeoutMs:this.asrIdleMs,pollMs:Math.min(1000,Math.max(5,this.asrIdleMs/4)),foregroundLimitMs:wasm?undefined:WEBGPU_WINDOW_LIMIT_MS,wallLimitMs:wasm?undefined:WEBGPU_WINDOW_WALL_LIMIT_MS,onTimeout:()=>worker.cancel()});
     this.check();
     const elapsedMs=benchmarkNow()-started;
     const profile=worker.lastGpuProfile;
     if(profile)this.bench(id,b=>({...b,profiler:{...(b.profiler??emptyPerformanceProfile()),
      gpuProfile:mergeGpuProfile(b.profiler?.gpuProfile,profile.sample,i+1)}}));
     this.bench(id,b=>({...addBenchmarkTiming(b,'asrAttemptMs',elapsedMs),attempts:b.attempts+1}));
     if(lane)this.resources.observePoolLane(lane,elapsedMs,pcm.length);
     this.observeAsrResources(id,lane??backend,'success');
     this.traceEvent(id,'window-result','asr',{...fields,elapsedMs,segmentCount:segments.length,gigaCompute:worker.lastGigaCompute});
     return {segments,elapsedMs};
    }catch(error){
     this.check();
     if(resourceFailure(error)||gpuFailureReason(error)==='resource')this.sampleAdaptiveBudget(id,true);
     this.observeAsrResources(id,lane??backend,'failure',wasm?null:gpuFailureReason(error));
     if(!wasm){
      if(worker===this.manager){
       gpuReady=false;
       if(gpuFailureReason(error)){
        this.asrGpuDisabled=true;this.resources.restrictAfterRecovery();worker.cancel();
       }
      }
      const snapshot=started===undefined?null:worker.lastDecoderSnapshot;
      if(snapshot)this.bench(id,b=>({...b,profiler:{...(b.profiler??emptyPerformanceProfile()),
       gpuProfile:mergeGpuProfile(b.profiler?.gpuProfile,snapshot,i+1,attempt)}}));
     }
     const auxiliaryFailure=Boolean(lane&&worker!==this.manager&&(resourceFailure(error)||Boolean(gpuFailureReason(error))||isRetryableAsrError(error,backend)));
     if(auxiliaryFailure){
      if(lane==='webgpu2'){this.resources.disableAuxiliaryGpu();this.gpuAuxReady=false}
      else this.asrCpuPoolDisabled=true;
      worker.cancel();this.observeAsrResources(id,undefined,undefined,undefined,lane==='webgpu2'?'auxiliary-gpu-inference-failed':'auxiliary-inference-failed');
     }
     if(worker.resourceBlocked)throw new WorkerDisposalError();
     this.traceEvent(id,ahead?'asr-lookahead-error':'window-error','asr',{...fields,errorKind:traceErrorKind(error),recoveryReason:wasm?undefined:gpuFailureReason(error)??undefined});
     if(started!==undefined)this.bench(id,b=>({...addBenchmarkTiming(b,'asrAttemptMs',benchmarkNow()-started!),attempts:b.attempts+1,failedAttempts:b.failedAttempts+1}));
     if(reuseMainCpu){worker.cancel();cpuReady=false;if(worker.resourceBlocked)throw new WorkerDisposalError()}
     if(!auxiliaryFailure&&!isRetryableAsrError(error,backend)&&!(!wasm&&started===undefined&&error instanceof Error&&/WebGPU (не восстановлен|unavailable)/i.test(error.message)))throw error;
    }finally{
     this.markWindow(lane??backend);
     if(wasm&&!lane&&!reuseMainCpu){
      worker.cancel();this.recoveryManager=null;
      if(worker.resourceBlocked){this.blockResources();throw new WorkerDisposalError()}
     }else if(worker===this.manager)this.asrHeartbeat=null;
    }
   }
  };
  if(pool){
   const canStart=pool.canStart;
   try{
    const cursor=await runGigaPool(host,{...pool,order:lanes=>this.resources.orderPoolLanes(lanes),prefetch,retire:(idle,busy)=>{
     const retired=this.resources.idleTailLanes(idle,busy,pool.lanes[0]);
     for(const lane of retired){
      const auxiliary=this.gigaWorkers.get(lane);if(!auxiliary)continue;
      auxiliary.cancel();
      if(auxiliary.resourceBlocked){this.blockResources();throw new WorkerDisposalError()}
      this.gigaWorkers.delete(lane);
      if(lane==='webgpu2')this.gpuAuxReady=false;
      if(lane!=='webgpu')this.traceEvent(id,'pool-worker-state','asr',{poolLane:lane,poolWorkerState:'cancel-requested'});
     }
     return retired;
    },canStart:()=>canStart()&&!this.asrCpuPoolDisabled&&(!pool.lanes.includes('webgpu')||!cpuReady&&!this.asrGpuDisabled)});
    // The failed GPU may have had no later window on which to restart.
    if(!this.asrGpuDisabled&&!gpuReady&&!cpuReady&&pool.lanes.includes('webgpu')){
     if(cursor===totalWindows)this.manager.cancel();
     else if(!this.job(id).asrQueue){
       try{await ensureGpu()}catch{this.check();if(this.manager.resourceBlocked)throw new WorkerDisposalError();this.asrGpuDisabled=true;await ensureMainCpu()}
      }
    }
    return cursor;
   }
   catch(error){this.manager.cancel();throw error}
   finally{await settleLookahead()}
  }
  const cursor=await recoverAsrQueue(host);
  const pending=this.job(id).asrQueue;
  if(pending)throw new MissingAsrWindows(Object.values(pending).filter(r=>r.gap).length);
  if(cursor<totalWindows&&!gpuReady&&!cpuReady){
   try{if(this.asrGpuDisabled)await ensureMainCpu();else await ensureGpu()}
   catch{
    this.check();if(this.manager.resourceBlocked)throw new WorkerDisposalError();
    if(!cpuReady){this.asrGpuDisabled=true;await ensureMainCpu()}
   }
  }
  const backend=gpuReady?'webgpu':'wasm';
  this.set({backend,operation:'Распознавание'});this.patch(id,{backend});
  return cursor;
 }
 // Auxiliary manager owns its own worker, progress callbacks and generation.
 // It never writes JobStore or modifies the ASR manager. Only the main
 // runner consumes its result after the ASR checkpoint barrier.
 private async startSpeakerOverlap(id:string,audio:SpeakerAudio,params:JobParams,restarting=false){
  const request=this.overlapOptions??this.overlapRequest;
  const job=this.job(id),hints=collectDeviceHints();
  const streaming=!(audio instanceof Float32Array);
  const pcmBytes=streaming?Math.min(audio.length,30*16000)*4:audio.byteLength;
  const jobBlock=restarting?null:overlapJobBlock({...job,params},this.alignmentEnabled,this.wordSpeakerEnabled,audio.length,streaming&&job.nextWindow===1);
  const decision=overlapAdmission({...request,deviceMemoryGiB:this.overlapOptions?this.overlapOptions.deviceMemoryGiB:hints.deviceMemoryGiB,
   logicalProcessors:this.overlapOptions?this.overlapOptions.logicalProcessors:hints.logicalProcessors,
   eligible:jobBlock===null,
   maxMode:this.resources.policy().effective==='max',webgpu:this.manager.capabilities?.active==='webgpu',pcmBytes});
  const fields={overlapHeadroomMiB:typeof request.availableMiB==='number'&&Number.isFinite(request.availableMiB)&&request.availableMiB>=0&&request.availableMiB<=1048576?request.availableMiB:undefined,overlapHeadroomKnown:request.availableMiB!==null,overlapJobBlock:jobBlock??undefined,overlapRecoveryCount:job.recoveryLedger?.totalRecoveries??0};
  const defer=(reason:Exclude<typeof decision,'admitted'>)=>{
   if(!params.diarize)return;
   const explanations={disabled:'отключён параллельный режим','ineligible-job':'ограничение задания',mode:'режим экономии',backend:'Whisper работает на CPU','device-hints':'ограничения устройства',headroom:'мало памяти','pcm-limit':'размер аудиобуфера',cache:'модели не в кэше'};
   this.traceEvent(id,'speaker-overlap-decision','speaker',{...fields,overlapReason:reason});
   this.set({speakerOverlap:{state:'fallback',percent:null,reason:explanations[reason]}});
  };
  if(decision!=='admitted')return defer(decision);
  if(this.sampleAdaptiveBudget(id).adaptiveBudget?.auxiliaryAllowed===false)return defer('headroom');
  const auxiliary=this.overlapOptions?.createManager()??new ModelManager();
  let cached=false;
  try{const c=await auxiliary.speakersCached();cached=c.segmentation&&c.embedding}catch{/* Missing/unreadable cache: normal sequential path. */}
  this.check();
  if(!cached)return defer('cache');
  if(this.sampleAdaptiveBudget(id).adaptiveBudget?.auxiliaryAllowed===false)return defer('headroom');
  if(this.resources.policy().effective!=='max')return defer('mode');
  this.traceEvent(id,'speaker-overlap-decision','speaker',{...fields,overlapReason:'admitted'});
  // A deliberately preempted pass still owns its reservation. An actual
  // inference failure can use the remaining sequential retry.
  if(!restarting)this.reserveAttempt(id,'diarization');
  await this.persist(id);this.check();
  // The auxiliary WASM worker requests bounded blocks from the shared decoder.
  auxiliary.forceSingleWasmThread=true;
  auxiliary.speakerComputeTrial=!streaming&&this.manager.computeTrial===true;
  this.overlapManager=auxiliary;
  this.set({speakerOverlap:{state:'running',percent:null}});
  auxiliary.onProgress=(status,percent)=>{
   void status;
   if(this.cancelled||this.state.activeId!==id||this.overlapManager!==auxiliary)return;
   if(!this.progressGate.allow(id+':speaker-overlap',benchmarkNow()))return;
   const value=typeof percent==='number'&&Number.isFinite(percent)?Math.max(0,Math.min(100,percent)):null;
   this.set({speakerOverlap:{state:'running',percent:value}});
  };
  const started=benchmarkNow();this.overlapAsrEndAt=null;
  this.traceEvent(id,'speaker-overlap-start','speaker',{pcmSamples:audio.length});
  this.traceEvent(id,'speaker-start','speaker');
  memoryMark('speaker-overlap-start',{pcmBytes});
  this.overlapTask=(async():Promise<OverlapResult>=>{
   let turns:SpeakerTurns|null=null;
   try{turns=await auxiliary.diarize(streaming?audio:audio.slice(),params.clustering)}
   catch{/* Bounded sequential fallback after ASR; no background writes/retry. */}
   finally{if(auxiliary.resourceBlocked)this.overlapRetirementFailed=true;if(this.overlapManager===auxiliary)this.overlapManager=null}
   memoryMark(turns===null?'speaker-overlap-failed':'speaker-overlap-finished');
   const endedAt=benchmarkNow();
   if(!this.cancelled&&this.state.activeId===id)this.set({speakerOverlap:{state:turns===null?'fallback':'ready',percent:turns===null?null:100}});
   return {turns,elapsedMs:endedAt-started,startedAt:started,endedAt,pass:auxiliary.lastSpeakerPass,blocked:auxiliary.resourceBlocked};
  })();
 }
 private async stopSpeakerOverlap(reason?:string){
  const auxiliary=this.overlapManager;
  if(auxiliary){auxiliary.cancel();await this.overlapTask;if(auxiliary.resourceBlocked)this.overlapRetirementFailed=true}
  if(reason&&auxiliary&&this.state.speakerOverlap?.state==='fallback')this.set({speakerOverlap:{state:'fallback',percent:null,reason}});
  if(this.overlapRetirementFailed)throw new WorkerDisposalError();
 }
 private async joinSpeakerOverlap(id:string):Promise<SpeakerTurns|null>{
  const task=this.overlapTask;if(!task)return null;
  this.set({operation:'Завершение разделения говорящих'});
  this.patch(id,{stage:'speakers',status:'Завершается разделение говорящих. Текст уже доступен.',percent:null});
  // No ASR inference remains. Free GPU memory before waiting for Speakers.
  this.releaseIdleModel(id);if(this.lifecycleBlocked)throw new WorkerDisposalError();
  const result=await task;this.overlapTask=null;this.check();
  if(result.blocked)throw new WorkerDisposalError();
  const overlapMs=Math.max(0,Math.min(result.endedAt,this.overlapAsrEndAt??result.startedAt)-result.startedAt);
  this.perf(id,'speakerPass',result.elapsedMs);
  const pass=result.pass;
  if(pass)this.bench(id,b=>{const prev=b.speakerPerformance??emptySpeakerPerformance();return {...b,speakerPerformance:{...prev,passes:prev.passes+1,failedPasses:prev.failedPasses+(pass.status==='passed'?0:1),lastPass:{...pass,threads:{...pass.threads}}}}});
  if(result.turns===null){this.set({speakerOverlap:undefined});this.traceEvent(id,'speaker-overlap-fallback','speaker',{elapsedMs:result.elapsedMs,overlapMs});this.traceEvent(id,'speaker-error','speaker',{elapsedMs:result.elapsedMs,errorKind:'other'});return null}
  this.finishAttempt(id,'diarization');
  this.bench(id,b=>addBenchmarkTiming(b,'speakerMs',result.elapsedMs));
  this.traceEvent(id,'speaker-overlap-join','speaker',{elapsedMs:result.elapsedMs,overlapMs,segmentCount:result.turns.length});
  this.traceEvent(id,'speaker-result','speaker',{elapsedMs:result.elapsedMs,segmentCount:result.turns.length});
  return result.turns;
 }
 private async runDiarization(id:string,audio:SpeakerAudio):Promise<SpeakerTurns>{
  for(;;){
   const attempt=this.reserveAttempt(id,'diarization');await this.persist(id);this.check();
   try{const turns=await this.runDiarizationAttempt(id,audio);this.finishAttempt(id,'diarization');return turns}
   catch(error){this.check();if(this.manager.resourceBlocked)throw new WorkerDisposalError();// If transfer consumed PCM, explicit resume reloads it and retains ASR.
    if(audio.length===0||!shouldRetryAsrWindow(error,attempt))throw error;this.resources.restrictAfterRecovery();this.manager.forceSingleWasmThread=true;}
  }
 }
 private async runDiarizationAttempt(id:string,audio:SpeakerAudio):Promise<SpeakerTurns>{
   this.set({operation:'Разделение говорящих'});
   this.traceEvent(id,'speaker-start','speaker');
   this.patch(id,{stage:'speakers',status:'Разделение говорящих. Текст уже доступен.',percent:null});await this.persist(id);this.check();
   // Select thread configuration once before creating the independent
   // speaker Worker. Do not restart the pass or re-run ASR on mode changes.
   this.manager.resourcePolicy=this.resources.policy();
   const speakerStarted=Date.now();let turns:Awaited<ReturnType<ModelManager['diarize']>>;
   const speakerMeasured=benchmarkNow();
   try{turns=await this.manager.diarize(audio,this.job(id).params.clustering)}catch(error){this.traceEvent(id,'speaker-error','speaker',{elapsedMs:Date.now()-speakerStarted,errorKind:traceErrorKind(error),...pcmValidationFields(error),...ffmpegFailureFields(error)});throw error}
   finally{
    this.perf(id,'speakerPass',benchmarkNow()-speakerMeasured);
    const pass=this.manager.lastSpeakerPass;
    if(pass)this.bench(id,b=>{const prev=b.speakerPerformance??emptySpeakerPerformance();return {...b,speakerPerformance:{...prev,passes:prev.passes+1,failedPasses:prev.failedPasses+(pass.status==='passed'?0:1),lastPass:{...pass,threads:{...pass.threads}}}}});
   }
   this.check();
   this.bench(id,b=>addBenchmarkTiming(b,'speakerMs',benchmarkNow()-speakerMeasured));
   this.traceEvent(id,'speaker-result','speaker',{elapsedMs:Date.now()-speakerStarted,segmentCount:turns.length});
  return turns;
 }
 private async runSpeakerAssignment(id:string,turns:SpeakerTurns,duration:number,words?:AlignmentReport){
   this.check();
   const job=this.job(id),segments=job.segments;
   if(!Array.isArray(turns)||turns.length>100000)throw new CheckpointIntegrityError();
   const alignmentStarted=benchmarkNow();let alignmentQueries=0,alignmentCandidates=0;
   const observe=(queries:number,candidates:number)=>{alignmentQueries=queries;alignmentCandidates=candidates};
   const wordResult=words?alignWordSpeakers(segments,turns,words,observe):undefined;
   const aligned=wordResult??alignSpeakers(segments,turns,observe,duration),speakerSegments=aligned.segments;
   if(job.wordSpeakerStats!==undefined&&(!wordResult||JSON.stringify(job.wordSpeakerStats)!==JSON.stringify(wordResult.wordStats)||JSON.stringify(job.speakerSegments)!==JSON.stringify(speakerSegments)))throw new CheckpointIntegrityError();
   this.bench(id,b=>{const prev=b.speakerPerformance??emptySpeakerPerformance();return {...b,speakerPerformance:{...prev,alignmentMs:prev.alignmentMs+benchmarkNow()-alignmentStarted,alignmentQueries:prev.alignmentQueries+alignmentQueries,alignmentCandidates:prev.alignmentCandidates+alignmentCandidates}}});
   const stats=aligned.stats;
   // Mapping diagnostics are numeric, contain no audio, speaker identifiers,
   // transcript text or source filename. ASR checkpoints remain untouched.
   this.traceEvent(id,'speaker-alignment','speaker',{segmentCount:stats.segments,unlabeled:stats.unlabeled,ambiguous:stats.ambiguous,uncovered:stats.uncovered,boundaryMatches:stats.boundaryMatches,speakerTurnShape:diagnoseSpeakerTurns(turns,duration),pcmSamples:Math.round(duration*16000)});
   const patch:Partial<Job>={speakerSegments,diagnostics:stats,stage:'speakers',status:'Разметка сохранена · итоговая проверка',percent:100,finalizationPending:true};
   if(wordResult){await this.commit(id,{...patch,wordSpeakerStats:wordResult.wordStats});this.check()}
   else this.patch(id,patch);
 }
 cancel(){if(!this.state.busy)return;const audioCheck=this.state.operation.startsWith('Проверка аудио');this.cancelled=true;this.abort?.abort();this.overlapManager?.cancel();this.recoveryManager?.cancel();for(const worker of this.gigaWorkers.values())worker.cancel();if(!audioCheck)this.manager.cancel();if(!audioCheck)this.set({backend:'Не инициализировано'});if(this.manager.resourceBlocked||this.recoveryManager?.resourceBlocked)this.blockResources()}
 async clearModel(model:AsrModelId,name:string){
  if(this.state.busy||this.state.speakerDownload!=='idle')return;
  this.set({busy:true,operation:'Очистка кэша',notice:''});
  const clear=async()=>{
   await this.manager.removeCachedModel(model);
   this.set({notice:'Кэш '+name+' очищен.'});
  };
  try{
   if(navigator.locks)await navigator.locks.request('iscribe-processing-v1',{ifAvailable:true},async lock=>{
    if(!lock)throw new Error('Дождитесь завершения операции в другой вкладке.');
    await clear();
   });
   else await clear();
  }catch(error){this.set({notice:'Не удалось очистить кэш '+name+'. '+message(error)})}
  finally{
   this.set({busy:false,operation:''});
   if(this.lifecycleBlocked)this.blockResources();else this.continuePending();
  }
 }
 async prepare(model:AsrModelId,wasmOnly=false){
  if(this.state.busy)return;
  if(this.lifecycleBlocked){this.blockResources();return}
  this.idleModelLease.cancel();this.set({busy:true,operation:'Подготовка модели',notice:''});this.cancelled=false;
  const controller=new AbortController();this.abort=controller;
  this.resources.beginRun();this.manager.forceSingleWasmThread=false;this.manager.resourcePolicy=this.resources.policy();
  const prepare=async()=>{
   this.check();
   this.set({operation:'Подготовка модели'});
   const prepared=await this.manager.prepare(model,{wasmOnly});
   this.check();this.set({backend:prepared.backend});
  };
  try{
   // Manual downloads may wait for a running transcription in another tab.
   // Job processing itself still requires an immediate, exclusive lease.
   if(typeof navigator!=='undefined'&&navigator.locks){
    this.manager.onWhisperProgress?.(model,{phase:'waiting'});
    await navigator.locks.request('iscribe-processing-v1',{signal:controller.signal},prepare);
   }else await prepare();
  }catch(error){
   if(this.cancelled)this.manager.onWhisperProgress?.(model,{phase:'cancelled'});
   else{
    const detail=message(error);
    this.manager.onWhisperProgress?.(model,{phase:'error',message:detail});
    this.set({notice:detail});
   }
  }
  finally{this.abort=null;this.manager.resourcePolicy=null;this.set({busy:false,operation:''});if(this.lifecycleBlocked)this.blockResources();else{this.scheduleIdleRelease();this.continuePending()}}
 }
 async preloadSpeakers(){
  if(this.lifecycleBlocked){this.blockResources();return}
  if(this.state.speakerDownload!=='idle')return;
  this.set({speakerDownload:'pending'});
  if(!this.state.busy)await this.drain();
 }
 private async downloadSpeakers(){
  this.cancelled=false;
  this.resources.beginRun();this.manager.forceSingleWasmThread=false;this.manager.resourcePolicy=this.resources.policy();
  this.set({speakerDownload:'loading',operation:'Загрузка моделей говорящих'});
  try{
   const cached=await this.manager.speakersCached();
   if(!this.cancelled&&!(cached.segmentation&&cached.embedding)){
    await this.manager.preloadSpeakers();
    this.set({backend:'Не инициализировано'});
   }
  }catch(error){if(error instanceof WorkerDisposalError||this.manager.resourceBlocked)this.blockResources();else if(!this.cancelled)this.set({notice:message(error)})}
  finally{this.manager.resourcePolicy=null;this.set({speakerDownload:'idle',operation:''})}
 }
 hasDiagnostics(){
  return this.frozenLog?this.frozenLog.size>0:this.state.jobs.some(job=>job.trace?.length||job.benchmark?.runs);
 }
 private reports(jobs=this.state.jobs){
  if(this.frozenLog)return this.frozenLog;
  const reports=new Map<string,RecordingReport>();
  for(const job of jobs)if(job.trace?.length||job.benchmark?.runs){
   reports.set(job.id,diagnosticReport(job,reports.size===0));
  }
  return reports;
 }
 async setLogging(enabled:boolean){
  if(!this.state.ready||enabled===this.state.logging)return;
  this.frozenLog=enabled?undefined:this.reports();
  setMemoryLogging(enabled);
  this.set({logging:enabled});
  try{await this.store.saveLogging(this.state.jobs.map(j=>j.id),this.frozenLog)}
  catch{this.set({notice:'Настройка журнала применена только в этой вкладке. Скачайте JSON до перезагрузки.'})}
 }
 exportDiagnostics(){
  const reports=this.reports();
  const ordered=[...reports].sort((a,b)=>(a[1].events[0]?.at??Infinity)-(b[1].events[0]?.at??Infinity));
  const recording=ordered.findIndex(([id])=>id===this.state.activeId)+1;
  const window=this.state.activeWindows?.webgpu;
  const sample=this.manager.lastDecoderSnapshot;
  const live=this.state.logging&&recording&&window&&sample?{recording,window,sample}:undefined;
  const report=combinedDiagnostics(ordered.map(([,report])=>report),live);
  const liveResources=this.state.logging&&recording?{
   recording,requestedMode:this.resources.selected,effectivePolicy:this.state.activeResourcePolicy,
   activeWindows:{...this.state.activeWindows},
   registeredAuxiliaryLanes:[...this.gigaWorkers.keys()],
   mainBackend:this.manager.capabilities?.active??null,
   activeGpuSessions:this.observedGpuSessions(),
   activeGpuWindows:(this.state.activeWindows?.webgpu?1:0)+(this.state.activeWindows?.webgpu2?1:0),
   gpuBinding:this.manager.gpuBinding??null,auxiliaryGpuBinding:this.gigaWorkers.get('webgpu2')?.gpuBinding??null,gpuFallback:this.manager.gpuFallback??null,
   physicalGpuIdentity:'unconfirmed',parallelGpuRestriction:'two-logical-sessions-physical-identity-unconfirmed',
   limitation:'Live snapshot of logical ASR workers; registered lanes are not proof of initialized sessions.'
  }:undefined;
  this.diagnosticDownload({...report,...(liveResources?{liveResources}:{}),...(this.manager.gpuChoice?{lastGpuProbe:{...this.manager.gpuChoice,backend:this.manager.capabilities?.active,binding:this.manager.gpuBinding,fallback:this.manager.gpuFallback}}:{})},'iscribe_diagnostics_'+report.generatedAt.replace(/\D/g,'')+'.json');
 }
 // Explicit private export, separate from anonymized diagnostic JSON.
 async exportAlignment(id:string){
  const job=await this.store.get(id,false),a=job?.alignmentCheckpoint;
  if(!job||!job.asrComplete||!job.sourceFingerprint||!validateAlignmentCheckpoint(a))throw new Error('Сохранённое выравнивание отсутствует.');
  const checkpoints=new CheckpointManager(this.store,id,job.sourceFingerprint);
  if(a.segmentCount!==job.segments.length||a.language!==job.params.language||a.samples!==Math.round((job.duration??0)*16000)||a.transcriptFingerprint!==await checkpoints.transcriptInput(job.segments))throw new CheckpointIntegrityError();
  const raw=await checkpoints.loadRaw('alignment',alignmentInputs(a));
  if(!validateAlignmentReport(raw,job.segments,a.samples,a.language)||!alignmentMatches(a,raw))throw new CheckpointIntegrityError();
  const blob=new Blob([JSON.stringify(alignmentExport(raw,job.segments),null,2)],{type:'application/json;charset=utf-8'});
  const url=URL.createObjectURL(blob),link=document.createElement('a');
  try{link.href=url;link.download='iscribe_word_alignment.json';document.body.appendChild(link);link.click()}
  finally{link.remove();setTimeout(()=>URL.revokeObjectURL(url),30000)}
 }
 async export(id:string,variant:'plain'|'time'|'speakers'){
  const job=this.job(id);
  if(variant!=='plain'&&job.finalQuality?.issues.includes('invalid-asr-rows'))throw new Error('Временные метки не прошли итоговую проверку. Скачайте обычный TXT.');
  if(variant==='speakers'&&(!job.speakerSegments||job.finalQuality?.issues.some(x=>x==='speaker-text-mismatch'||x==='invalid-speaker-rows')))throw new Error('Проверенный результат со спикерами отсутствует. Скачайте обычный TXT.');
  const segments:TranscriptSegment[]=variant==='speakers'?job.speakerSegments!:(job.volatileSegments??(job.asrQueue?partialTranscript(job):job.segments));
  const rescue=variant==='plain'&&job.finalQuality?.status==='blocked'&&job.finalQuality.issues.includes('invalid-asr-rows');
  const groupWords=job.params.model.startsWith('gigaam-');
  const text=rescue?formatRecoveryText(segments,groupWords):formatTranscript(segments,{timestamps:variant!=='plain',diarize:variant==='speakers',groupWords});
  if(!text.trim())throw new Error('Текст для скачивания отсутствует.');
  const partial=!job.asrComplete||job.finalQuality?.status==='blocked'||(variant==='speakers'&&job.stage!=='done');
  const date=job.recordedDate&&validRecordingDate(job.recordedDate)?job.recordedDate:
   await recordingDate(job.name,await this.store.audio(id).catch(()=>undefined),job.updated);
  this.download(text,transcriptFilename(job.name,date,partial));
 }
}
function message(error:unknown){return error instanceof Error?error.message:String(error)}
