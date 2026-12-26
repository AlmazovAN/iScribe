import {benchmark} from './gpuBenchmark';
type Timing=Awaited<ReturnType<typeof benchmark>>;
export function describeGpu(a:GPUAdapter){
 const info=a.info;
 const features=Array.from(a.features).sort();
 const limits:Record<string,number>={};
 for(const key in a.limits){
  const value=a.limits[key as keyof GPUSupportedLimits];
  if(typeof value==='number')limits[key]=value;
 }
 return {vendor:info?.vendor,architecture:info?.architecture,device:info?.device,description:info?.description,
  fallback:info?.isFallbackAdapter??(a as {isFallbackAdapter?:boolean}).isFallbackAdapter,features,limits,fp16:features.includes('shader-f16'),
  subgroups:features.includes('subgroups'),timestamp:features.includes('timestamp-query')};
}
export function gpuPowerPreference(high=false):GPUPowerPreference{
 return high?'high-performance':'low-power';
}
export type GpuAdapterDescription=ReturnType<typeof describeGpu>;
type Info=GpuAdapterDescription;
export type GpuBindingObservation={preference:GPUPowerPreference;actualPreference?:GPUPowerPreference|'default';adapter?:Info;
 physicalIdentity:'unconfirmed';binding:'explicit-device'|'none';state:'device-created'|'session-ready'|'lost'|'failed'|'unconfirmed';
 reason?:'adapter-unavailable'|'software-adapter'|'device-create-failed'|'gpu-session-failed'|'gpu-device-lost'|'session-binding-unobserved'};
export type AdapterEvidence={physicalIdentity:'unconfirmed',comparison:'unknown'|'matching-reported-info'|'different-reported-info',gpuType:'unknown',lowPowerRequested:boolean,highPerformanceRequested:boolean};
export function adapterEvidence(low?:Info,high?:Info,highRequested=false,lowRequested=true):AdapterEvidence{
 const fields=(a:Info)=>[a.vendor,a.architecture,a.device,a.description].map(v=>v?.trim()||'');
 let comparison:AdapterEvidence['comparison']='unknown';
 if(low&&high){
  const a=fields(low),b=fields(high);
  if(a.some((v,i)=>v&&b[i]&&v!==b[i]))comparison='different-reported-info';
  else if(a.some((v,i)=>v&&v===b[i]))comparison='matching-reported-info';
 }
 return {physicalIdentity:'unconfirmed',comparison,gpuType:'unknown',lowPowerRequested:lowRequested,highPerformanceRequested:highRequested};
}
export type Choice={model:string,high:boolean,reason:string,standard?:Info,candidate?:Info,baseline?:Timing,result?:Timing,cached?:boolean,evidence?:AdapterEvidence};
export function faster(a:Timing,b:Timing){
 const keys=['matrix','fp32','parallel','copy'] as const;
 return keys.every(k=>Number.isFinite(a[k])&&Number.isFinite(b[k])&&a[k]>0&&b[k]>0&&b[k]<=1.1*a[k])
  &&keys.filter(k=>b[k]<0.85*a[k]).length>=3;
}
export async function chooseGpu(model:string,gpu:GPU|undefined,refresh=false,compareHigh=true):Promise<Choice>{
 const choice:Choice={model,high:false,reason:'unavailable'};
 choice.evidence=adapterEvidence(undefined,undefined,false,false);
 if(!gpu)return choice;
 const controller=new AbortController();
 const signal=controller.signal;
 const probe=async()=>{
  choice.evidence=adapterEvidence();
  const base=await gpu.requestAdapter({powerPreference:gpuPowerPreference()}).catch(()=>null);
  if(base)choice.standard=describeGpu(base);
  signal.throwIfAborted();
  choice.evidence=adapterEvidence(choice.standard);
  if(!compareHigh)return {...choice,reason:base&&!choice.standard?.fallback?'low-power':'unavailable'};
  choice.evidence=adapterEvidence(choice.standard,undefined,true);
  const high=await gpu.requestAdapter({powerPreference:gpuPowerPreference(true)}).catch(()=>null);
  signal.throwIfAborted();
  if(!high)return {...choice,reason:base?'high-unavailable':'unavailable'};
  choice.candidate=describeGpu(high);
  choice.evidence=adapterEvidence(choice.standard,choice.candidate,true);
  if(choice.candidate.fallback)return {...choice,reason:'software'};
  // Hints do not enumerate physical GPUs. If the low-power adapter works and
  // the browser cannot distinguish the reported identities, keep the same
  // device policy as medium and do not allocate two benchmark devices.
  if(base&&!choice.standard?.fallback&&choice.evidence.comparison!=='different-reported-info')
   return {...choice,reason:'physical-adapter-unconfirmed'};
  const key='iscribe.gpu.v2.'+model;
  const signature=JSON.stringify([navigator.userAgent,choice.standard,choice.candidate]);
  if(!refresh)try{
   const saved=JSON.parse(localStorage.getItem(key)??'null');
   if(saved?.signature===signature&&Date.now()>=saved.at&&Date.now()-saved.at<7*86400000&&saved.result&&saved.baseline){
    choice.baseline=saved.baseline;choice.result=saved.result;choice.cached=true;
   }
  }catch{/* Storage is optional. */}
  if(!choice.cached){
   if(base&&!choice.standard?.fallback)choice.baseline=await benchmark(base,signal);
   choice.result=await benchmark(high,signal);
   signal.throwIfAborted();
   try{localStorage.setItem(key,JSON.stringify({signature,at:Date.now(),baseline:choice.baseline,result:choice.result}))}catch{/* Private browsing. */}
  }
  choice.high=choice.baseline?faster(choice.baseline,choice.result!):true;
  choice.reason=choice.high?'preferred':'no-gain';
  return choice;
 };
 let timer:ReturnType<typeof setTimeout>|undefined;
 try{
  return await Promise.race([probe(),new Promise<Choice>(resolve=>{
   timer=setTimeout(()=>{controller.abort();resolve({...choice,high:false,reason:'timeout'})},8000);
  })]);
 }catch{return {...choice,high:false,reason:'probe-failed'}}
 finally{clearTimeout(timer)}
}
