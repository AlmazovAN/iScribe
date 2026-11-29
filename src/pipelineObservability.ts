// PIPE-14. Bounded cumulative observations independent of the recent trace ring.
// All durations are observed wall time; interrupted stages never get invented durations.
import {PIPELINE_STAGES,type PipelineStage} from './pipelineOrchestrator';
const OUTCOMES=['completed','deferred','skipped','reused','failed','cancelled','requested','manual','interrupted'] as const;
const ARTIFACTS=['pcm','window-pcm','asr','vad','alignment','diarization'] as const;
const OPERATIONS=['full-decode','stream-open','stream-window','asr','diarization'] as const;
const ERRORS=['worker','timeout','inference','network','storage','cancelled','invalid-audio','decoder','other'] as const;
const BACKENDS=['webgpu','webnn','wasm','unknown'] as const;
type Outcome=typeof OUTCOMES[number];
type Artifact=typeof ARTIFACTS[number];
type Operation=typeof OPERATIONS[number];
type ErrorKind=typeof ERRORS[number];
type Backend=typeof BACKENDS[number];
export type StageObservation={starts:number;outcomes:Partial<Record<Outcome,number>>;timed:number;totalMs:number;maxMs:number};
type ArtifactObservation={saved:number;reused:number;cleanupFailed:number};
type RecoveryObservation={reserved:number;retryReserved:number;exhausted:number};
export type PipelineObservations={revision:1;runs:number;stages:Partial<Record<PipelineStage,StageObservation>>;artifacts:Partial<Record<Artifact,ArtifactObservation>>;recovery:Partial<Record<Operation,RecoveryObservation>>;stageFailures:Partial<Record<ErrorKind,number>>;asrAttempts:Partial<Record<Backend,number>>;openStage?:PipelineStage;lastStage?:PipelineStage;lastOutcome?:Outcome|'running';lastFailure?:{stage:PipelineStage;kind:ErrorKind};};
type Event={code:string;pipelineStage?:unknown;pipelineState?:unknown;elapsedMs?:unknown;artifactStage?:unknown;artifactState?:unknown;recoveryOperation?:unknown;attempt?:unknown;backend?:unknown;errorKind?:unknown};
const inList=<T extends string>(values:readonly T[],v:unknown):v is T=>typeof v==='string'&&values.includes(v as T);
const count=(v:unknown):number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0?v:0;
const ms=(v:unknown):number|null=>typeof v==='number'&&Number.isFinite(v)&&v>=0?v:null;
const inc=(v:number)=>Math.min(Number.MAX_SAFE_INTEGER,v+1);
const emptyStage=():StageObservation=>({starts:0,outcomes:{},timed:0,totalMs:0,maxMs:0});
export function emptyPipelineObservations():PipelineObservations{return {revision:1,runs:0,stages:{},artifacts:{},recovery:{},stageFailures:{},asrAttempts:{}}}
function closeStage(p:PipelineObservations,stage:PipelineStage,outcome:Outcome,duration:unknown){
 const s=p.stages[stage]??emptyStage(),elapsed=ms(duration);
 const updated={...s,outcomes:{...s.outcomes,[outcome]:inc(s.outcomes[outcome]??0)}};
 if(elapsed!==null){updated.timed=inc(s.timed);updated.totalMs=Math.min(Number.MAX_SAFE_INTEGER,s.totalMs+elapsed);updated.maxMs=Math.max(s.maxMs,elapsed)}
 return {...p,stages:{...p.stages,[stage]:updated},openStage:p.openStage===stage?undefined:p.openStage,lastStage:stage,lastOutcome:outcome};
}
export function observePipeline(previous:PipelineObservations|undefined,e:Event):PipelineObservations|undefined{
 let p=previous??emptyPipelineObservations();
 if(e.code==='job-start'){
  if(p.openStage)p=closeStage(p,p.openStage,'interrupted',undefined);
  return {...p,runs:inc(p.runs),lastStage:undefined,lastOutcome:undefined};
 }
 if(e.code==='pipeline-stage'&&inList(PIPELINE_STAGES,e.pipelineStage)){
  const stage=e.pipelineStage;
  if(e.pipelineState==='running'){
   if(p.openStage)p=closeStage(p,p.openStage,'interrupted',undefined);
   const s=p.stages[stage]??emptyStage();
   return {...p,openStage:stage,lastStage:stage,lastOutcome:'running',stages:{...p.stages,[stage]:{...s,starts:inc(s.starts)}}};
  }
  if(!inList(OUTCOMES,e.pipelineState)||e.pipelineState==='interrupted')return previous;
  const outcome=e.pipelineState;
  p=closeStage(p,stage,outcome,e.elapsedMs);
  if(outcome==='failed'||outcome==='cancelled'){
   const kind=outcome==='cancelled'?'cancelled':inList(ERRORS,e.errorKind)?e.errorKind:'other';
   p={...p,stageFailures:{...p.stageFailures,[kind]:inc(p.stageFailures[kind]??0)},lastFailure:{stage,kind}};
  }
  return p;
 }
 if((e.code==='job-error'||e.code==='job-cancelled')&&p.openStage)return closeStage(p,p.openStage,'interrupted',undefined);
 if(e.code==='checkpoint-artifact'&&inList(ARTIFACTS,e.artifactStage)){
  const key=e.artifactState==='saved'?'saved':e.artifactState==='reused'?'reused':e.artifactState==='cleanup-failed'?'cleanupFailed':null;
  if(!key)return previous;
  const stage=e.artifactStage,a=p.artifacts[stage]??{saved:0,reused:0,cleanupFailed:0};
  return {...p,artifacts:{...p.artifacts,[stage]:{...a,[key]:inc(a[key])}}};
 }
 if((e.code==='recovery-reserved'||e.code==='recovery-exhausted')&&inList(OPERATIONS,e.recoveryOperation)){
  const op=e.recoveryOperation,r=p.recovery[op]??{reserved:0,retryReserved:0,exhausted:0};
  return {...p,recovery:{...p.recovery,[op]:e.code==='recovery-reserved'?{...r,reserved:inc(r.reserved),retryReserved:e.attempt===2?inc(r.retryReserved):r.retryReserved}:{...r,exhausted:inc(r.exhausted)}}};
 }
 if(e.code==='asr-dispatched'||e.code==='window-dispatch'){
  const backend=inList(BACKENDS,e.backend)?e.backend:'unknown';
  return {...p,asrAttempts:{...p.asrAttempts,[backend]:inc(p.asrAttempts[backend]??0)}};
 }
 return previous;
}
// Closed projection for export. Unknown fields and string payloads never propagate.
export function pipelineObservationReport(value:PipelineObservations|undefined){
 if(!value||value.revision!==1)return null;
 const stages=PIPELINE_STAGES.map(stage=>{
  const s=value.stages?.[stage];
  const timed=count(s?.timed);
  const outcomes=Object.fromEntries(OUTCOMES.map(k=>[k,count(s?.outcomes?.[k])])) as Record<Outcome,number>;
  return {stage,starts:count(s?.starts),outcomes,timed,totalMs:timed?ms(s?.totalMs):null,maxMs:timed?ms(s?.maxMs):null};
 });
 const artifacts=Object.fromEntries(ARTIFACTS.map(k=>{const a=value.artifacts?.[k];return [k,{saved:count(a?.saved),reused:count(a?.reused),cleanupFailed:count(a?.cleanupFailed)}]}));
 const recovery=Object.fromEntries(OPERATIONS.map(k=>{const r=value.recovery?.[k];return [k,{reserved:count(r?.reserved),retryReserved:count(r?.retryReserved),exhausted:count(r?.exhausted)}]}));
 const failure=value.lastFailure;
 return {revision:1,scope:'observed-and-checkpointed-since-pipe14',runs:count(value.runs),stages,artifacts,recovery,
  stageFailures:Object.fromEntries(ERRORS.map(k=>[k,count(value.stageFailures?.[k])])),
  asrAttemptsByInitializedBackend:Object.fromEntries(BACKENDS.map(k=>[k,count(value.asrAttempts?.[k])])) as Record<Backend,number>,
  resourceMeasurementLimits:{cpuUtilizationPercent:null,gpuUtilizationPercent:null,systemRamBytes:null,gpuMemoryBytes:null,wasmMemoryBytes:null,operatorExecution:null},
  lastStage:inList(PIPELINE_STAGES,value.lastStage)?value.lastStage:null,lastOutcome:value.lastOutcome==='running'||inList(OUTCOMES,value.lastOutcome)?value.lastOutcome:null,
  unfinishedStage:inList(PIPELINE_STAGES,value.openStage)?value.openStage:null,
  lastStageFailure:failure&&inList(PIPELINE_STAGES,failure.stage)&&inList(ERRORS,failure.kind)?{stage:failure.stage,kind:failure.kind}:null,
  limitations:['Elapsed stage time includes waits, retries and checkpoint writes; not CPU/GPU busy time.',
   'Skipped or replayed stages without measured duration and interrupted stages have no inferred time.',
   'Counts include only observations retained at durable checkpoints; pre-PIPE-14 and lost uncommitted events are not reconstructed.',
   'Artifact counts are observed save/reuse events, not cache hit rate or measured time saved; reserved retries are not proof of dispatch. ASR backend counts use dispatch events.']};
}
