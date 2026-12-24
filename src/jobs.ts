import type {TranscriptSegment} from '@yourdevice/engine';
import type {AsrModelId} from './ml/manager';
import {createFailureDiagnostic,type JobFailure,type PageExitEvent} from './jobDiagnostics';
import type {TraceEvent,TraceErrorKind,StreamStage} from './jobTrace';
import type {AudioInspectionReport} from './audioValidation';
import type {JobBenchmark} from './benchmark';
import type {StreamRecoveryState} from './ml/recoveryPolicy';
import type {RecoveryLedger} from './recoveryManager';
import type {SpeechWindowPlan} from './speechSegmentation';
import type {AsrQualitySummary} from './ml/asrQuality';
import type {AlignmentCheckpoint} from './ml/forcedAlignment';
import type {WordSpeakerStats} from './ml/speakers';
import type {QueuePriority} from './queueManager';
import type {FinalQualityReport} from './finalQuality';
import type {PipelineObservations} from './pipelineObservability';
import type {DecoderIdentity} from './decoderDiagnostics';
export type JobParams={enhancement?:import('./enhance').Enhancement;model:AsrModelId;language:'ru'|'en';diarize:boolean;clustering?:import('./ml/clusteringBackend').ClusteringBackend};
export type AudioCheck={status:'passed';checkedAt:number;report:AudioInspectionReport}|{status:'failed';checkedAt:number;problem:string};
export type SpeakerDiagnostics={turns:number;unlabeled:number;segments:number;zeroDuration:number;emptyText?:number;validTurns?:number;invalidTurns?:number;mergedTurns?:number;speakerCount?:number;turnCoverageSeconds?:number;labeled?:number;overlapMatches?:number;boundaryMatches?:number;ambiguous?:number;uncovered?:number;weakEvidence?:number;invalidSegments?:number};
export type WindowInspectionStrategy='whole'|'split';
export type WindowInspection={window:number;strategy:WindowInspectionStrategy;status:'passed'|'failed'|'cancelled';checkedAt:number;elapsedMs:number;startSample?:number;endSample?:number;totalWindows?:number;report?:AudioInspectionReport;errorKind?:TraceErrorKind;failureStage?:StreamStage;completedParts:number};
export type JobStage='waiting'|'queued'|'preparing'|'recognizing'|'speakers'|'done'|'partial'|'interrupted'|'cancelled'|'error';
export type Job={asrQueue?:import('./asrQueue').AsrQueue;id:string;name:string;size:number;recordedDate?:string;duration?:number;params:JobParams;stage:JobStage;status:string;percent:number|null;segments:TranscriptSegment[];volatileSegments?:TranscriptSegment[];speakerSegments?:TranscriptSegment[];asrComplete:boolean;nextWindow:number;updated:number;queueOrder?:number;queuePriority?:QueuePriority;backend?:string;failure?:JobFailure;error?:string;trace?:TraceEvent[];streamRecovery?:StreamRecoveryState;recoveryLedger?:RecoveryLedger;windowPlan?:SpeechWindowPlan;asrQuality?:AsrQualitySummary;alignmentCheckpoint?:AlignmentCheckpoint;wordSpeakerStats?:WordSpeakerStats;finalQuality?:FinalQualityReport;pipelineObservations?:PipelineObservations;finalizationPending?:boolean;decoderIdentity?:DecoderIdentity;sourceFingerprint?:string;artifactContract?:string;fullDecodeRecoveries?:number;fullFrameRecoveryExpectedSamples?:number;audioCheck?:AudioCheck;windowInspections?:WindowInspection[];benchmark?:JobBenchmark;diagnostics?:SpeakerDiagnostics;};
export const isRunning=(stage:JobStage)=>['preparing','recognizing','speakers'].includes(stage);
export function recoverJob(job:Job,observedExit:PageExitEvent|null=null):Job{
 // Queued work is durable intent, not an interrupted inference. A legacy
 // queued record without an order cannot safely be auto-inserted in a FIFO.
 if(job.stage==='queued'&&typeof job.queueOrder==='number'&&Number.isSafeInteger(job.queueOrder)&&job.queueOrder>0)
  return {...job,status:'В очереди · восстановлено после перезагрузки'};
 if(!isRunning(job.stage)&&job.stage!=='queued')return job;
 const explanation=observedExit
  ? 'Зафиксирован выход со страницы (pagehide). Неизвестно, была ли это перезагрузка, закрытие или переход.'
  : 'Предыдущая сессия завершилась. Точная причина неизвестна.';
 return {...job,stage:'interrupted',
  status:job.asrComplete?'Текст сохранён. Можно повторить разделение говорящих.':'Обработка прервана. Можно продолжить с сохранённого фрагмента.',
  percent:null,failure:createFailureDiagnostic(job,'session-ended',explanation,job.backend,job.nextWindow,observedExit)};
}
export function createJob(file:File,params:JobParams):Job{
 return {id:crypto.randomUUID(),name:file.name,size:file.size,params:{...params},stage:'waiting',status:'Ожидает',percent:0,segments:[],asrComplete:false,nextWindow:0,updated:Date.now()};
}
// Same 30 s / 5 s overlap and midpoint cuts as the pinned engine. A checkpoint
// is committed ONLY after a whole window: interrupted windows are replayed.
export function audioWindows(samples:number,streamed=false){
 if(!Number.isSafeInteger(samples)||samples<0||(!streamed&&samples>3600*16000))throw new Error('Некорректная длина PCM: допустимо до одного часа при 16 кГц.');
 const out:{start:number;end:number;first:boolean;last:boolean}[]=[];
 for(let start=0;start<samples;start+=25*16000){const end=Math.min(start+30*16000,samples);out.push({start,end,first:start===0,last:end===samples});if(end===samples)break}return out;
}
export function absoluteSegments(segments:TranscriptSegment[],window:ReturnType<typeof audioWindows>[number]){
 const offset=window.start/16000;
 return segments.map(s=>{
  if(!s||typeof s.text!=='string'||!Number.isFinite(s.start)||!Number.isFinite(s.end)||s.start<0||s.end<s.start||
     s.end>(window.end-window.start)/16000+1)
   throw new Error('Некорректные временные метки ASR в текущем окне. Контрольная точка не изменена.');
  return {...s,start:s.start+offset,end:s.end+offset};
 }).filter(s=>{
  const mid=(s.start+s.end)/2;return (window.first||mid>=offset+2.5)&&(window.last||mid<window.end/16000-2.5);
 });
}
