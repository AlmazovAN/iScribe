import {getModelCapabilities} from './performance/modelCapabilities';
import type {GigaGpuProbeReport} from './performance/gigaGpuProbe';
import type {GigaComputeObservation} from './performance/gigaCompute';
import type {GpuKernelSample} from './performance/gpuProfile';
import {summarizeDecoderTrace} from './performance/decoderTrace';
import {memoryReport} from './performance/memoryProfiler';
import type {OverlapDecision,OverlapJobBlock} from './performance/speakerOverlap';
import type {Job} from './jobs';
import {qualitySummary,type AsrWindowQuality} from './ml/asrQuality';
import {validateAlignmentCheckpoint} from './ml/forcedAlignment';
import {wordSpeakerSummary,type SpeakerTurnShape} from './ml/speakers';
import {finalQualitySummary,type FinalQualityReport} from './finalQuality';
import {pipelineObservationReport} from './pipelineObservability';
import {recoveryReport,type RecoveryOperation} from './recoveryManager';
import {expectedWindows} from './jobDiagnostics';
import {benchmarkReport} from './benchmark';
import type {PipelineStage,PipelineState,PipelineReason} from './pipelineOrchestrator';
import {AudioValidationError,type PcmQualityEvidence} from './audioValidation';
import {decoderReport,FfmpegDecoderError,type AudioDecoderKind,type DecoderRoute,type FfmpegFailure,type FfmpegStage,type FfmpegDetailCode} from './decoderDiagnostics';

// Structured diagnostic events deliberately omit filenames, transcript text,
// raw exception messages, audio buffers and browser/device identifiers.
export type TracePhase='job'|'audio'|'model'|'asr'|'checkpoint'|'speaker';
export type TraceCode=
 'pool-admission'|'pool-worker-state'|
 'pipeline-stage'|'checkpoint-artifact'|'vad-result'|'vad-fallback'|'segmentation-plan'|'asr-quality'|'alignment-result'|'alignment-fallback'|'recovery-reserved'|'recovery-exhausted'|
 'decoder-selected'|'decoder-full-retry'|'decoder-frame-recovered'|'decoder-duration-estimate-mismatch'|'decoder-full-error'|'decoder-open-error'|'job-start'|'audio-start'|'audio-ready'|'audio-check-start'|'audio-check-pass'|'audio-check-error'|'model-start'|'model-ready'|
 'window-inspection-start'|'window-inspection-pass'|'window-inspection-error'|'window-inspection-cancelled'|
 'stream-rotation-start'|'stream-rotation-ready'|'stream-rotation-error'|'stream-session-closed'|'stream-session-close-error'|
 'stream-split-start'|'stream-split-part-ready'|'stream-split-ready'|
 'stream-recovery-start'|'stream-reopen-ready'|'stream-recovered'|'stream-recovery-stop'|
 'stream-read-start'|'stream-samples'|'stream-read-end'|'stream-resample-start'|'stream-resample-end'|'stream-pcm-check-start'|'stream-pcm-check-end'|'checkpoint-start'|
 'window-start'|'window-attempt'|'asr-dispatched'|'window-result'|'window-error'|'window-retry'|
 'window-pcm-ready'|'window-dispatch'|'visibility-change'|
 'decoder-slow-sustained'|'decoder-speed-restart-ready'|'decoder-speed-restart-skipped'|'decoder-speed-restart-error'|
 'asr-webgpu-return-ready'|'asr-webgpu-return-fallback'|
 'asr-lookahead-dispatch'|'asr-lookahead-error'|'asr-lookahead-reused'|
 'checkpoint-committed'|'checkpoint-error'|'speaker-start'|'speaker-result'|'speaker-alignment'|'speaker-error'|
 'speaker-overlap-decision'|'speaker-overlap-start'|'speaker-overlap-join'|'speaker-overlap-fallback'|'speaker-overlap-stop'|
 'job-complete'|'job-error'|'job-cancelled'|'final-quality'|'final-readback-error';
export type TraceErrorKind='worker'|'timeout'|'inference'|'network'|'storage'|'cancelled'|'invalid-audio'|'decoder'|'other';
export type TraceBackend='webgpu'|'webnn'|'wasm'|'unknown';
export type StreamStage='open'|'decode'|'resample'|'pcm-check';
export type TraceEvent={
 poolReason?:'model-or-factory'|'resource-budget'|'adaptive-budget'|'mode'|'remaining-windows'|'recovery'|'retry-interval'|'allowed'|'cache-unavailable';
 poolLane?:'wasm'|'wasm2'|'webgpu2';
 poolWorkerState?:'registered'|'ready'|'failed'|'cancel-requested';
 poolRequestedAuxiliaries?:number;
 modelCacheBefore?:boolean;modelCacheAfter?:boolean;modelHttpRequests?:number;
 at:number;
 phase:TracePhase;
 code:TraceCode;
 artifactStage?:'pcm'|'window-pcm'|'asr'|'diarization'|'vad'|'alignment';
 alignedSegments?:number;
 unalignedSegments?:number;
 alignedWords?:number;
 segmentationMode?:'fixed'|'pause-aware';
 adjustedCuts?:number;
 asrQuality?:AsrWindowQuality;
 gigaCompute?:GigaComputeObservation;
 gigaGpuProbe?:GigaGpuProbeReport;
 finalQuality?:FinalQualityReport;
 vadFrames?:number;
 vadSpeechSamples?:number;
 vadIntervals?:number;
 artifactState?:'saved'|'reused'|'cleanup-failed';
 artifactIntegrityFailure?:boolean;
 pipelineStage?:PipelineStage;
 pipelineState?:PipelineState;
 pipelineReason?:PipelineReason;
 elapsedMs?:number;
 backend?:TraceBackend;
 window?:number;
 totalWindows?:number;
 attempt?:number;
 workerGeneration?:number;
 queuedAt?:number;
 pcmReadyAt?:number;
 pcmWaitMs?:number;
 visibility?:DocumentVisibilityState;
 startSample?:number;
 endSample?:number;
 pcmSamples?:number;
 pcmQuality?:PcmQualityEvidence;
 pcmFailureReason?:AudioValidationError['reason'];
 pcmFailureWindow?:number;
 pcmFailureSample?:number;
 durationDeltaSamples?:number;
 decoderId?:number;
 decoderKind?:AudioDecoderKind;
 decoderRoute?:DecoderRoute;
 decoderFailure?:FfmpegFailure;
 decoderFailureStage?:FfmpegStage;
 decoderExitCode?:number;
 decoderDetails?:FfmpegDetailCode[];
 decoderErrorLines?:number;
 decoderExpectedSamples?:number;
 decoderActualSamples?:number;
 recoveryCount?:number;
 recoveryOperation?:RecoveryOperation;
 recoveryLimit?:'operation'|'job';
 decoderWindows?:number;
 rotationCount?:number;
 closeReason?:'rotation'|'recovery'|'finish'|'error'|'cancel';
 strategy?:'whole'|'split';
 part?:number;
 totalParts?:number;
 streamStage?:StreamStage;
 packets?:number;
 decodedFrames?:number;
 sourceSampleRate?:number;
 jsHeapBytes?:number;
 committedWindows?:number;
 decoderMedianMs?:number;
 decoderSlowFraction?:number;
 decoderSteadyCalls?:number;
 segmentCount?:number;
 unlabeled?:number;
 ambiguous?:number;
 uncovered?:number;
 boundaryMatches?:number;
 speakerTurnShape?:SpeakerTurnShape;
 overlapReason?:OverlapDecision;
 overlapHeadroomMiB?:number;
 overlapHeadroomKnown?:boolean;
 overlapJobBlock?:OverlapJobBlock;
 overlapRecoveryCount?:number;
 overlapStopReason?:'policy'|'asr-error'|'asr-restart'|'decoder-slowdown';
 overlapMs?:number;
 errorKind?:TraceErrorKind;
 recoveryReason?:TraceErrorKind|'gpu-device-lost'|'resource'|'gpu-unavailable';
};
export function pcmValidationFields(error:unknown):Pick<TraceEvent,'pcmFailureReason'|'pcmFailureWindow'|'pcmFailureSample'>{
 if(!(error instanceof AudioValidationError))return {};
 return {pcmFailureReason:error.reason,pcmFailureWindow:error.windowNumber??undefined,pcmFailureSample:error.sampleIndex??undefined};
}
export const MAX_TRACE_EVENTS=4096;
export function appendTrace(events:readonly TraceEvent[]|undefined,event:TraceEvent):TraceEvent[]{
 return [...(events??[]),event].slice(-MAX_TRACE_EVENTS);
}
export function traceHeapBytes():number|undefined{
 const bytes=(typeof performance==='undefined'?undefined:(performance as Performance&{memory?:{usedJSHeapSize?:number}}).memory?.usedJSHeapSize);
 return typeof bytes==='number'&&Number.isFinite(bytes)&&bytes>0?bytes:undefined;
}
export function traceBackend(raw:unknown):TraceBackend{
 return raw==='webgpu'||raw==='webnn'||raw==='wasm'?raw:'unknown';
}
export function traceErrorKind(error:unknown):TraceErrorKind{
 if(error instanceof FfmpegDecoderError)return error.failure==='timeout'?'timeout':error.failure==='worker'?'worker':'decoder';
 if(error&&typeof error==='object'){
  const value=error as {code?:unknown;name?:unknown};
  if(value.name==='WorkerStalledError'||value.name==='StreamDecodeStalledError')return 'timeout';
  if(value.code==='audio-validation-failed')return 'invalid-audio';
  if(value.code==='checkpoint-integrity'||value.code==='final-readback-failed')return 'storage';
  if(value.code==='worker-failed'||value.code==='worker-disposal-failed')return 'worker';
  if(value.code==='transcribe-failed'||value.code==='asr-quality-invalid')return 'inference';
  if(value.name==='AbortError')return 'cancelled';
  if(value.name==='QuotaExceededError'||value.code==='storage-failed')return 'storage';
  if(value.name==='NetworkError'||value.code==='network-failed')return 'network';
 }
 // Do not inspect, classify or export arbitrary error.message strings:
 // they can contain source paths, filenames or captured audio/transcript data.
 return 'other';
}
export function diagnosticReport(job:Job,includeMemory=true){
 const now=Date.now();
 const events=[...(job.trace??[])].reverse();
 const last=events.find(e=>e.phase==='asr'&&(e.code==='window-attempt'||e.code==='window-result'||e.code==='window-error'));
 const activeAttempt=job.stage==='recognizing'&&last?.code==='window-attempt'?{
  window:last.window??null,attempt:last.attempt??null,backend:last.backend??null,
  startedAt:last.at,elapsedSinceAttemptEventMs:Math.max(0,now-last.at)
 }:null;
 const failure=job.failure?{
  reason:job.failure.reason,
  stage:job.failure.stage,
  backend:traceBackend(job.failure.backend),
  completedWindows:job.failure.completedWindows,
  totalWindows:job.failure.totalWindows,
  checkpointSeconds:job.failure.checkpointSeconds,
  observedExit:job.failure.observedExit
 }:null;
 return {
  schema:'iscribe.diagnostics.v1',
  ...((profile=>profile?{memoryProfile:profile}:{ })(includeMemory?memoryReport():null)),
  generatedAt:new Date(now).toISOString(),
  activeAsrAttempt:activeAttempt,
  benchmark:job.benchmark?.runs?benchmarkReport(job):null,
  job:{
   model:job.params.model,
   language:job.params.language,
   diarizationEnabled:job.params.diarize,
   stage:job.stage,
   fileSizeBytes:job.size,
   durationSeconds:job.duration??null,
   committedWindows:job.nextWindow,
   totalWindows:expectedWindows(job.duration,job.windowPlan),
   segmentationMode:job.windowPlan?'pause-aware':'fixed',
   asrComplete:job.asrComplete,
   backend:traceBackend(job.backend)
  },
  modelCapabilities:getModelCapabilities(job.params.model),
  decoder:decoderReport(job.decoderIdentity),
  fullDecodeRecoveries:job.fullDecodeRecoveries??0,
  recoveryLedger:recoveryReport(job.recoveryLedger),
  ...(job.asrQueue?{asrQueue:Object.entries(job.asrQueue).map(([key,r])=>({
   window:Number(key)+1,attempt:Number(r.attempts),ready:Boolean(r.result),gap:r.gap===true
  }))}:{}),
  asrQuality:qualitySummary(job.asrQuality),
  finalQuality:finalQualitySummary(job.finalQuality),
  pipelineObservability:pipelineObservationReport(job.pipelineObservations),
  wordSpeakerAssignment:wordSpeakerSummary(job.wordSpeakerStats),
  wordAlignment:validateAlignmentCheckpoint(job.alignmentCheckpoint)?{alignedSegments:job.alignmentCheckpoint.alignedSegments,unalignedSegments:job.alignmentCheckpoint.segmentCount-job.alignmentCheckpoint.alignedSegments,alignedWords:job.alignmentCheckpoint.alignedWords}:null,
  frameRecoveryExpectedSamples:job.fullFrameRecoveryExpectedSamples??null,
  streamRecovery:job.streamRecovery?{window:job.streamRecovery.window,windowRecoveries:job.streamRecovery.windowRecoveries,totalRecoveries:job.streamRecovery.totalRecoveries}:null,
  lastFailure:failure,
  audioCheck:job.audioCheck?.status==='passed'?job.audioCheck:job.audioCheck?.status==='failed'?{status:'failed',checkedAt:job.audioCheck.checkedAt}:null,
  windowInspections:(job.windowInspections??[]).map(r=>({window:r.window,strategy:r.strategy,status:r.status,checkedAt:r.checkedAt,elapsedMs:r.elapsedMs,startSample:r.startSample,endSample:r.endSample,totalWindows:r.totalWindows,completedParts:r.completedParts,errorKind:r.errorKind,failureStage:r.failureStage,report:r.report?{pcmSamples:r.report.pcmSamples,durationSeconds:r.report.durationSeconds,windowCount:r.report.windowCount,quietWindows:r.report.quietWindows,nearClippedWindows:r.report.nearClippedWindows,peakAbsolute:r.report.peakAbsolute,quality:r.report.quality}:undefined})),
  speakerAlignment:job.diagnostics?{
   turns:job.diagnostics.turns,validTurns:job.diagnostics.validTurns??null,
   invalidTurns:job.diagnostics.invalidTurns??null,mergedTurns:job.diagnostics.mergedTurns??null,
   speakerCount:job.diagnostics.speakerCount??null,turnCoverageSeconds:job.diagnostics.turnCoverageSeconds??null,
   segments:job.diagnostics.segments,emptyText:job.diagnostics.emptyText??null,labeled:job.diagnostics.labeled??null,
   unlabeled:job.diagnostics.unlabeled,overlapMatches:job.diagnostics.overlapMatches??null,
   boundaryMatches:job.diagnostics.boundaryMatches??null,ambiguous:job.diagnostics.ambiguous??null,
   uncovered:job.diagnostics.uncovered??null,weakEvidence:job.diagnostics.weakEvidence??null,
   invalidSegments:job.diagnostics.invalidSegments??null,zeroDuration:job.diagnostics.zeroDuration
  }:null,
  events:job.trace??[],
  eventsLimit:MAX_TRACE_EVENTS,
  notice:'Лог не содержит аудио, текста записи, имени исходного файла и сообщений исключений.'
 };
}
export type RecordingReport=ReturnType<typeof diagnosticReport>;
// Assign export-local numbers in first-event order. No file names or persistent IDs.
export function combinedDiagnostics(reports:RecordingReport[],live?:{recording:number;window:number;sample:GpuKernelSample}){
 const ordered=[...reports].sort((a,b)=>(a.events[0]?.at??Infinity)-(b.events[0]?.at??Infinity));
 const events:(TraceEvent&{recording:number})[]=[];
 const recordings=ordered.map(({events:trace,...summary},index)=>{
  const recording=index+1;
  for(const event of trace)events.push({...event,recording});
  return {...summary,recording,eventCount:trace.length};
 });
 events.sort((a,b)=>a.at-b.at);
 const trace=live?.sample.engine?.decoderTrace;
 return {schema:'iscribe.diagnostics.v2',generatedAt:new Date().toISOString(),recordings,events,
  ...(live&&trace?{activeDecoder:{recording:live.recording,window:live.window,trace:summarizeDecoderTrace(trace)}}:{})};
}
export function downloadDiagnosticJson(report:ReturnType<typeof combinedDiagnostics>,filename:string):void{
 const blob=new Blob([JSON.stringify(report,null,2)],{type:'application/json;charset=utf-8'});
 const url=URL.createObjectURL(blob);
 const link=document.createElement('a');link.href=url;link.download=filename;
 try{document.body.appendChild(link);link.click()}
 finally{link.remove();setTimeout(()=>URL.revokeObjectURL(url),30000)}
}
