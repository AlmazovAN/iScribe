import {collectDeviceHints,type DeviceHints} from './profiler';
import {AdaptiveBudget,readMainThreadHeapRatio} from './adaptiveBudget';
import {AdaptivePrefetch} from './adaptivePrefetch';
import {DEFAULT_PERFORMANCE_MODE} from './profiles';
import {asrAuxiliaryLimit,asrGpuAuxiliaryLimit,executionProfile,resolveResourcePolicy} from './resourcePolicy';
import {isPerformanceMode,type PerformanceMode,type ResourcePolicy} from './types';
import {capGigaLaneBudget} from './gigaTrial';
export const RESOURCE_MODE_KEY='iscribe:performance-mode:v1';
type ModeStorage=Pick<Storage,'getItem'|'setItem'>;
function browserStorage():ModeStorage|null{
 try{return typeof localStorage==='undefined'?null:localStorage}catch{return null}
}
export class ResourceManager{
 private mode:PerformanceMode=DEFAULT_PERFORMANCE_MODE;
 private cap:PerformanceMode='max';
 private gpuAuxiliaryDisabled=false;
 private hints:DeviceHints;
 private readonly adaptive=new AdaptivePrefetch();
 private readonly budget=new AdaptiveBudget();
 private maxTrial:'observe'|'expanded'|'locked-one'|'locked-two'='observe';
 private misses=0;
 private laneRates=new Map<string,{samples:number;rate:number}>();
 // Use only measured inference duration per second of PCM; this is not GPU
 // occupancy. A free lane stays eligible even if another lane is faster.
 observePoolLane(lane:string,elapsedMs:number,pcmSamples:number):void{
  if(!Number.isFinite(elapsedMs)||elapsedMs<=0||!Number.isFinite(pcmSamples)||pcmSamples<=0)return;
  const rate=elapsedMs*16000/pcmSamples,old=this.laneRates.get(lane);
  this.laneRates.set(lane,{samples:(old?.samples??0)+1,rate:old?old.rate*0.75+rate*0.25:rate});
 }
 orderPoolLanes<T extends string>(lanes:T[]):T[]{
  if(lanes.some(lane=>(this.laneRates.get(lane)?.samples??0)<2))return lanes;
  return [...lanes].sort((a,b)=>this.laneRates.get(a)!.rate-this.laneRates.get(b)!.rate);
 }
 idleTailLanes<T extends string>(idle:T[],busy:T[],primary:T):T[]{
  const gpu=(lane:T)=>lane==='webgpu'||lane==='webgpu2';
  // If a GPU might fail, preserve one CPU for its existing in-pool retry.
  const keepCpu=busy.some(gpu)&&!busy.some(lane=>!gpu(lane))?idle.find(lane=>!gpu(lane)):undefined;
  return idle.filter(lane=>lane!==primary&&lane!==keepCpu);
 }
 poolPrefetchAllowed():boolean{
  const policy=this.policy();
  return policy.effective==='max'&&policy.targetPrefetchWindows>0&&policy.adaptiveBudget?.auxiliaryAllowed!==false;
 }
 private resetTrial(){this.maxTrial='observe';this.misses=0}
 private canTrial(){const m=this.hints.deviceMemoryGiB;return executionProfile(this.mode)==='max'&&this.cap==='max'&&m!==null&&Number.isFinite(m)&&m>=8&&this.hints.webGpuApi===true}
 constructor(private readonly storage:ModeStorage|null=browserStorage(),hints:DeviceHints=collectDeviceHints(),private readonly readHeap:()=>number|null=readMainThreadHeapRatio){
  this.hints=hints;
  try{const saved=storage?.getItem(RESOURCE_MODE_KEY);if(isPerformanceMode(saved))this.mode=saved}catch{/* Storage optional. */}
 }
 get selected():PerformanceMode{return this.mode}
 select(mode:PerformanceMode):void{
  if(!isPerformanceMode(mode))return;
  if(this.mode!==mode){this.adaptive.reset();this.resetTrial()}
  this.mode=mode;
  try{this.storage?.setItem(RESOURCE_MODE_KEY,mode)}catch{/* Keep session preference. */}
 }
 beginRun():void{this.laneRates.clear();this.gpuAuxiliaryDisabled=false;this.budget.reset();this.adaptive.reset();this.resetTrial();this.cap='max';this.hints=collectDeviceHints()}
 // Only existing retryable worker/GPU failure handling invokes this. It does
 // not add retries or interpret unknown failures as proof of memory pressure.
 restrictAfterRecovery():void{this.cap=this.cap==='max'?'medium':'eco';this.maxTrial='locked-one';this.misses=0}
 // One job-scoped decision point for CPU/GPU auxiliary session admission.
 disableAuxiliaryGpu():void{this.gpuAuxiliaryDisabled=true}
 asrLaneBudget(model:string,backend:string,explicitPrimaryGpu:boolean){
  const policy=this.policy();
  return capGigaLaneBudget({cpu:asrAuxiliaryLimit(model,policy,this.hints,backend),gpu:this.gpuAuxiliaryDisabled?0:asrGpuAuxiliaryLimit(model,policy,this.hints,backend,explicitPrimaryGpu)},model,backend);
 }
 sampleMemoryPressure():boolean{return this.budget.observe(this.readHeap())}
 noteAllocationFailure():boolean{return this.budget.allocationFailure()}
 observePrefetch(ready:boolean,waitMs:number):void{
  if(!this.budget.snapshot().auxiliaryAllowed)return;
  if(this.canTrial()&&this.maxTrial==='observe'){
   this.misses=!ready&&Number.isFinite(waitMs)&&waitMs>=100?this.misses+1:0;
   if(this.misses>=3){this.maxTrial='expanded';this.misses=0}
  }else if(this.canTrial()&&this.maxTrial==='expanded'){
   this.misses=!ready&&Number.isFinite(waitMs)&&waitMs>=100?this.misses+1:0;
   if(this.misses>=3){this.maxTrial='locked-two';this.misses=0}
  }
  if(!this.canTrial())this.adaptive.observe(resolveResourcePolicy(this.mode,this.hints,this.cap).targetPrefetchWindows,ready,waitMs);
 }
 policy():ResourcePolicy{
  const base=resolveResourcePolicy(this.mode,this.hints,this.cap);
  const expanded=this.canTrial()&&this.maxTrial==='expanded';
  const target=expanded?4:this.canTrial()?2:this.adaptive.target(base.targetPrefetchWindows);
  const adaptiveBudget=this.budget.snapshot();
  const reasons:ResourcePolicy['reasons']=expanded?[...base.reasons,'prefetch-max-trial']:target!==base.targetPrefetchWindows?[...base.reasons,'prefetch-adaptive']:base.reasons;
  return {...base,targetPrefetchWindows:adaptiveBudget.auxiliaryAllowed?target:0,maxPrefetchTrial:this.maxTrial,prefetchAdaptation:this.adaptive.snapshot(),adaptiveBudget,
   reasons:adaptiveBudget.auxiliaryAllowed?reasons:[...reasons,'adaptive-budget']};
 }
}
export function waitAtBoundary(ms:number,signal:AbortSignal):Promise<void>{
 signal.throwIfAborted();
 if(ms<=0)return Promise.resolve();
 return new Promise<void>((resolve,reject)=>{
  const finish=()=>{signal.removeEventListener('abort',abort);resolve()};
  const timer=setTimeout(finish,ms);
  const abort=()=>{clearTimeout(timer);signal.removeEventListener('abort',abort);reject(signal.reason??new DOMException('Aborted','AbortError'))};
  signal.addEventListener('abort',abort,{once:true});
 });
}
