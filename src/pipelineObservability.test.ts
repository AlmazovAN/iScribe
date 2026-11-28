import {expect,it} from 'vitest';
import {observePipeline,emptyPipelineObservations,pipelineObservationReport,type PipelineObservations} from './pipelineObservability';
type Event=Parameters<typeof observePipeline>[1];
const fold=(events:Event[],p?:PipelineObservations)=>events.reduce<PipelineObservations|undefined>(observePipeline,p);
const run={code:'job-start'};
const stage=(pipelineStage:string,pipelineState:string,elapsedMs?:number,errorKind?:string):Event=>({code:'pipeline-stage',pipelineStage,pipelineState,elapsedMs,errorKind});
const report=(events:Event[])=>pipelineObservationReport(fold(events))!;
it('PIPE-14 sums measured stages across runs without fabricating skip times',()=>{
 const r=report([run,stage('decode','running'),stage('decode','completed',100),run,stage('decode','running'),stage('decode','completed',250),stage('vad','skipped')]);
 expect(r.runs).toBe(2);expect(r.stages.find(s=>s.stage==='decode')).toMatchObject({totalMs:350,maxMs:250,timed:2,starts:2});
 expect(r.stages.find(s=>s.stage==='vad')?.totalMs).toBeNull();expect(r.stages.find(s=>s.stage==='asr')?.totalMs).toBeNull();
});
it('PIPE-14 preserves unfinished stage across reload, then counts interruption with no invented duration',()=>{
 const p=fold([run,stage('asr','running')]);expect(pipelineObservationReport(p)?.unfinishedStage).toBe('asr');
 const r=pipelineObservationReport(fold([run,stage('asr','running'),stage('asr','completed',12)],structuredClone(p)))!;
 expect(r.stages.find(s=>s.stage==='asr')).toMatchObject({totalMs:12,outcomes:{interrupted:1,completed:1}});
 expect(r.unfinishedStage).toBeNull();
});
it('PIPE-14 counts failures once, retains last failure and distinguishes cancellation',()=>{
 const r=report([run,stage('decode','running'),stage('decode','failed',50,'timeout'),{code:'job-error'},run,stage('asr','running'),stage('asr','cancelled',7,'other'),{code:'job-cancelled'}]);
 expect(r.stageFailures).toMatchObject({timeout:1,cancelled:1});expect(r.stages.find(s=>s.stage==='decode')?.outcomes.interrupted).toBe(0);
 expect(r.lastStageFailure).toEqual({stage:'asr',kind:'cancelled'});
});
it('PIPE-14 separates artifact saves/reuse/cleanup and recovery reservations',()=>{
 const r=report([run,...['saved','reused','cleanup-failed'].map(artifactState=>({code:'checkpoint-artifact',artifactStage:'window-pcm',artifactState})),{code:'recovery-reserved',recoveryOperation:'asr',attempt:1},{code:'recovery-reserved',recoveryOperation:'asr',attempt:2},{code:'recovery-exhausted',recoveryOperation:'asr'}]);
 expect(r.artifacts['window-pcm']).toEqual({saved:1,reused:1,cleanupFailed:1});expect(r.recovery.asr).toEqual({reserved:2,retryReserved:1,exhausted:1});
});
it('PIPE-14 keeps cumulative counts beyond the recent event ring',()=>{
 let p=fold([run,stage('asr','running')]);
 for(let i=0;i<6000;i++)p=observePipeline(p,{code:'asr-dispatched',backend:i%2?'webgpu':'wasm'});
 const r=pipelineObservationReport(p)!;expect(r.asrAttemptsByInitializedBackend).toMatchObject({webgpu:3000,wasm:3000});expect(JSON.stringify(p).length).toBeLessThan(500);expect(r.unfinishedStage).toBe('asr');
});
it('PIPE-14 redacts arbitrary values and represents unmeasured resource utilization as null',()=>{
 const p=fold([run,{code:'asr-dispatched',backend:'SECRET'},stage('decode','running'),stage('decode','failed',NaN,'SECRET'),{code:'checkpoint-artifact',artifactStage:'SECRET',artifactState:'saved'}])!;
 const r=pipelineObservationReport({...p,private:'SECRET',lastStage:'SECRET'} as unknown as PipelineObservations)!;
 expect(r.asrAttemptsByInitializedBackend.unknown).toBe(1);expect(r.stageFailures.other).toBe(1);expect(r.stages.find(s=>s.stage==='decode')?.totalMs).toBeNull();
 expect(JSON.stringify(r)).not.toContain('SECRET');expect(r.lastStage).toBeNull();expect(Object.values(r.resourceMeasurementLimits).every(v=>v===null)).toBe(true);
});
it('PIPE-14 does not reconstruct missing historical evidence',()=>{
 expect(pipelineObservationReport(fold([run,{code:'window-attempt',backend:'webgpu'}]))?.asrAttemptsByInitializedBackend.webgpu).toBe(0);
 expect(pipelineObservationReport(undefined)).toBeNull();expect(observePipeline(undefined,{code:'audio-start'})).toBeUndefined();
 const p=emptyPipelineObservations();expect(observePipeline(p,{code:'audio-start'})).toBe(p);expect(pipelineObservationReport({revision:2} as unknown as PipelineObservations)).toBeNull();
});
