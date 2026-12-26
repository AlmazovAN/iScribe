import {readFileSync,readdirSync,statSync,mkdirSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';

export const MODELS=['whisper-base','whisper-small','whisper-large-v3','gigaam-v4-rnnt','gigaam-multilingual-v2'];
export const MODES=['eco','medium','max'];
const num=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0?x:null;
const bool=x=>typeof x==='boolean'?x:null;
const oneOf=(x,values)=>values.includes(x)?x:null;
const sha=x=>typeof x==='string'&&/^[a-f0-9]{7,40}$/i.test(x)?x.toLowerCase():null;
const count=(o,k)=>num(o?.[k]);

function row(record,source,ordinal){
 const j=record?.job??{},b=record?.benchmark??{},c=b.firstRunContext??{},a=b.asrCompute??{},q=record?.finalQuality??{};
 const r=b.resourceManagement??{},last=r.lastPolicy??{},mode=oneOf(c.mode,MODES);
 const revision=sha(c.buildRevision),model=oneOf(j.model,MODELS);
 const launch=oneOf(c.launch,['standalone','web']);
 const counts=r.requestedWindowCounts??{};
 const mixed=mode!==null&&(MODES.some(m=>m!==mode&&(num(counts[m])??0)>0)||
  (oneOf(a.requestedMode,MODES)!==null&&a.requestedMode!==mode));
 const complete=j.asrComplete===true&&j.stage==='done'&&num(j.totalWindows)>0&&j.committedWindows===j.totalWindows&&
  (!Array.isArray(record.asrQueue)||record.asrQueue.length===0)&&
  (q.status==='verified'||q.status==='warnings')&&q.expectedWindows===j.totalWindows&&q.committedWindows===j.committedWindows&&
  (j.diarizationEnabled!==true||q.speakerState==='complete');
 const quality=oneOf(q.status,['verified','warnings','blocked']);
 const status=!model||!mode||!revision||!launch||mixed?'unattributed':!complete?'incomplete':quality==='warnings'?'complete-with-warnings':'complete';
 const heap=num(b.mainThreadHeap?.observedPeakBytes);
 const device=b.performanceProfiler?.device??{};
 return {source,recording:ordinal,revision,launch,model,mode,mixedMode:mixed,status,hardwareAcceptance:'NOT TESTED',
  language:oneOf(j.language,['ru','en']),diarization:bool(j.diarizationEnabled),durationSeconds:num(j.durationSeconds),sourceSizeBytes:num(j.fileSizeBytes),
  deviceMemoryHintGiB:num(device.deviceMemoryGiB),logicalProcessors:num(device.logicalProcessors),
  residentAtStart:bool(c.modelResidentAtStart),freshRun:b.runs===1&&b.resumedRuns===0&&c.startCheckpoint===0&&c.calibrationRequested===false,
  committedWindows:num(j.committedWindows),expectedWindows:num(j.totalWindows),finalQuality:quality,speakerState:oneOf(q.speakerState,['disabled','unavailable','missing','partial','complete']),
  elapsedMs:num(b.timingsMs?.jobRuns),runRtf:num(b.measuredRunRtf),asrWallRtf:num(b.asrWallRtf),asrAttemptRtf:num(b.asrRtf),
  windowP50Ms:num(b.asrWindowMs?.p50),windowP95Ms:num(b.asrWindowMs?.p95),windowTimingSampleCount:num(b.asrWindowMs?.count),
  attempts:num(b.attempts),failedAttempts:num(b.failedAttempts),recoveries:num(b.workerRecoveries),resumedRuns:num(b.resumedRuns),
  wasmSuccess:count(a.successfulInferences,'wasm'),wasm2Success:count(a.successfulInferences,'wasm2'),
  webgpuSuccess:count(a.successfulInferences,'webgpu'),webgpu2Success:count(a.successfulInferences,'webgpu2'),
  wasmFailures:count(a.failedInferences,'wasm'),wasm2Failures:count(a.failedInferences,'wasm2'),
  webgpuFailures:count(a.failedInferences,'webgpu'),webgpu2Failures:count(a.failedInferences,'webgpu2'),
  peakGpuSessions:num(a.peakGpuSessions),peakCpuWindows:num(a.peakActiveCpuWindows),peakGpuWindows:num(a.peakActiveGpuWindows),
  peakConcurrentWindows:num(a.peakConcurrentWindows),fourLaneOverlap:bool(a.fourLaneOverlapObserved),
  primaryGpuBinding:oneOf(a.lastGpuBinding?.state,['session-ready','device-created','lost','failed','unconfirmed']),
  auxiliaryGpuBinding:oneOf(a.lastAuxiliaryGpuBinding?.state,['session-ready','device-created','lost','failed','unconfirmed']),
  gpuPreference:oneOf(a.requestedGpuPreference,['low-power','high-performance']),
  adaptiveRestricted:last.adaptiveBudget?.auxiliaryAllowed===false?true:bool(last.adaptiveBudget?.auxiliaryAllowed===true?false:null),
  budgetReason:oneOf(last.adaptiveBudget?.reason,['heap-limit','allocation-failure']),
  heapPeakMiB:heap===null?null:Math.round(heap/1048576*100)/100,
  secondaryGpuInitFailures:count(a.poolRestrictions,'auxiliary-gpu-init-failed'),secondaryGpuInferenceFailures:count(a.poolRestrictions,'auxiliary-gpu-inference-failed')
 };
}
export function summarizeDiagnostics(documents){
 const observations=[],rejected=[];
 for(const [index,document] of documents.entries()){
  const source=index+1;
  const records=document?.schema==='iscribe.diagnostics.v2'&&Array.isArray(document.recordings)?document.recordings:
   document?.schema==='iscribe.diagnostics.v1'?[document]:null;
  if(!records){rejected.push({source,reason:'invalid-or-unsupported-diagnostics'});continue}
  for(const [ordinal,record] of records.entries())observations.push(row(record,source,ordinal+1));
 }
 // Never pool launches/builds or declare hardware acceptance. These are export
 // snapshots, not proven independent runs; repeated exports can repeat jobs.
 const groups=new Map();
 for(const r of observations){
  if(!r.revision||!r.launch||!r.model||!r.mode||r.mixedMode)continue;
  const key=r.revision+':'+r.launch;
  if(!groups.has(key))groups.set(key,{revision:r.revision,launch:r.launch,cells:MODELS.flatMap(model=>MODES.map(mode=>({model,mode,observations:0,complete:0,withWarnings:0,incomplete:0,freshComplete:0,peakFourLaneObserved:false,concurrencyKnown:false,hardwareAcceptance:'NOT TESTED'})))});
  const cell=groups.get(key).cells.find(c=>c.model===r.model&&c.mode===r.mode);
  cell.observations++;
  if(r.status==='complete')cell.complete++;
  else if(r.status==='complete-with-warnings')cell.withWarnings++;
  else cell.incomplete++;
  if(r.freshRun&&(r.status==='complete'||r.status==='complete-with-warnings'))cell.freshComplete++;
  if(r.fourLaneOverlap!==null)cell.concurrencyKnown=true;
  if(r.fourLaneOverlap===true)cell.peakFourLaneObserved=true;
 }
 const matrices=[...groups.values()].map(g=>({...g,cells:g.cells.map(c=>({...c,coverage:c.complete>0?'complete':c.withWarnings>0?'complete-with-warnings':c.observations>0?'incomplete':'missing',
  peakFourLaneObserved:c.concurrencyKnown?c.peakFourLaneObserved:null}))}));
 return {schema:'iscribe.perf08.summary.v1',hardwareAcceptance:'NOT TESTED',observations,matrices,rejected,
  limitations:['Observations are diagnostic snapshots, not authenticated independent runs. Repeated exports may repeat jobs.',
   'Matrices group build and launch only; workload, device and cache conditions are listed per observation, not presumed identical.',
   'Logical active-window peaks are not physical GPU utilization; heap is main-thread JS heap only. Null means unknown.',
   'RTFs are separate measures: job wall, ASR wall, cumulative inference attempts; never rank or sum overlapping timings.',
   'No automatic quality, offline, memory, hardware or release acceptance. Verify TXT, hardware and external measurements separately.']};
}
export function observationsCsv(summary){
 const headers=Object.keys(row({},0,0));
 return '\uFEFF'+[headers.join(';'),...summary.observations.map(r=>headers.map(k=>r[k]??'').join(';'))].join('\r\n')+'\r\n';
}
function inputFiles(inputs){
 const paths=[];
 for(const input of inputs){
  if(statSync(input).isDirectory())for(const item of readdirSync(input,{withFileTypes:true})){
   if(item.isFile()&&item.name.toLowerCase().endsWith('.json'))paths.push(join(input,item.name));
  }
  else paths.push(input);
 }
 return [...new Set(paths.map(p=>resolve(p)))];
}
function main(args){
 const index=args.indexOf('--out'),out=index>=0?args[index+1]:null;
 const inputs=index>=0?args.filter((_,i)=>i!==index&&i!==index+1):args;
 if(!inputs.length||(index>=0&&!out))throw new Error('Usage: npm.cmd run perf:acceptance -- <diagnostics JSON or folder> [--out <new output folder>]');
 const paths=inputFiles(inputs);
 if(!paths.length||paths.length>100)throw new Error('Provide 1–100 diagnostic JSON files.');
 const documents=paths.map(path=>{
  try{if(statSync(path).size>64*1024*1024)return null;return JSON.parse(readFileSync(path,'utf8').replace(/^\uFEFF/,''))}catch{return null}
 });
 const summary=summarizeDiagnostics(documents);
 if(out){
  mkdirSync(out,{recursive:true});
  writeFileSync(join(out,'perf08-summary.json'),JSON.stringify(summary,null,2),{flag:'wx'});
  writeFileSync(join(out,'perf08-observations.csv'),observationsCsv(summary),{flag:'wx'});
  console.log('PERF-08: '+summary.observations.length+' observations; '+summary.rejected.length+' rejected files; hardware NOT TESTED.');
 }else console.log(JSON.stringify(summary,null,2));
 if(!summary.observations.length)process.exitCode=1;
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 try{main(process.argv.slice(2))}catch{console.error('PERF-08: provide readable JSON input and an unused output folder. See docs/performance/PERF-08-ACCEPTANCE.md');process.exitCode=1}
}
