import {InferenceSession,env as ortEnv} from 'onnxruntime-web/webgpu';
import {describeGpu,type GpuBindingObservation} from '../performance/gpuChoice';

type Notify=(observation:GpuBindingObservation)=>void;
type GpuOwner={device:GPUDevice;check:()=>void;ready:()=>void;fail:()=>void;release:()=>void};

// A GPUAdapter is local to its realm. Re-request in the computation worker,
// then pass the resulting GPUDevice to each WebGPU EP in that worker.
export async function createAsrGpu(preference:GPUPowerPreference,notify:Notify):Promise<GpuOwner>{
 let failure:GpuBindingObservation['reason']='adapter-unavailable';
 const preferences:(GPUPowerPreference|undefined)[]=preference==='high-performance'
  ?[preference,'low-power',undefined]:[preference,undefined];
 for(const requested of preferences){
  let adapter:GPUAdapter|null=null;
  try{adapter=await navigator.gpu?.requestAdapter(requested?{powerPreference:requested}:undefined)??null}catch{/* Try the next browser preference. */}
  if(!adapter)continue;
  const info=describeGpu(adapter);
  if(info.fallback){failure='software-adapter';continue}
  try{
   const requiredFeatures=Array.from(adapter.features).filter(f=>f==='shader-f16'||f==='timestamp-query'||f==='subgroups');
   const requiredLimits={
    maxBufferSize:adapter.limits.maxBufferSize,
    maxStorageBufferBindingSize:adapter.limits.maxStorageBufferBindingSize,
    maxComputeWorkgroupStorageSize:adapter.limits.maxComputeWorkgroupStorageSize,
    maxComputeInvocationsPerWorkgroup:adapter.limits.maxComputeInvocationsPerWorkgroup,
    maxComputeWorkgroupSizeX:adapter.limits.maxComputeWorkgroupSizeX,
    maxComputeWorkgroupSizeY:adapter.limits.maxComputeWorkgroupSizeY,
    maxComputeWorkgroupSizeZ:adapter.limits.maxComputeWorkgroupSizeZ,
    maxStorageBuffersPerShaderStage:adapter.limits.maxStorageBuffersPerShaderStage
   };
   const device=await adapter.requestDevice({requiredFeatures,requiredLimits});
   // Keep the ORT initialization probe consistent with the explicit EP device.
   try{ortEnv.webgpu.adapter=adapter}catch{/* EP options still carry the explicit device. */}
   const observation:GpuBindingObservation={preference,actualPreference:requested??'default',adapter:info,
    physicalIdentity:'unconfirmed',binding:'explicit-device',state:'device-created',
    ...(requested!==preference?{reason:failure}:{})};
   let lost=false,released=false;
   notify(observation);
   void device.lost.then(()=>{
    lost=true;if(!released)notify({...observation,state:'lost',reason:'gpu-device-lost'});
   });
   return {device,check:()=>{if(lost||released)throw Object.assign(new Error('GPU device lost'),{code:'gpu-device-lost'})},
    ready:()=>{if(!lost&&!released)notify({...observation,state:'session-ready'})},
    fail:()=>{if(!lost&&!released)notify({...observation,state:'failed',reason:'gpu-session-failed'})},
    release:()=>{released=true;device.destroy()}};
  }catch{failure='device-create-failed'}
 }
 notify({preference,physicalIdentity:'unconfirmed',binding:'none',state:'failed',reason:failure});
 throw Object.assign(new Error('WebGPU adapter or device unavailable'),{code:'gpu-unavailable'});
}

// Transformers and iScribe use the same pinned onnxruntime-web/webgpu entry.
// Install before engine init; the async device is acquired only when an actual
// WebGPU session is requested (not for WASM, WebNN, or CPU-only models).
export function bindWhisperGpu(preference:GPUPowerPreference,notify:Notify){
 const original=InferenceSession.create;
 let owner:Promise<GpuOwner>|undefined;
 InferenceSession.create=(async(...args:unknown[])=>{
  const options=args[1] as InferenceSession.SessionOptions|undefined;
  const providers=options?.executionProviders;
  if(!providers?.some(p=>typeof p==='string'?p==='webgpu':p.name==='webgpu'))
   return Reflect.apply(original,InferenceSession,args);
  const gpu=await (owner??=createAsrGpu(preference,notify));
  gpu.check();
  args[1]={...options,executionProviders:providers.map(p=>(typeof p==='string'?p==='webgpu':p.name==='webgpu')
   ?{...(typeof p==='string'?{name:'webgpu'}:p),device:gpu.device}:p)};
  try{
   const session=await Reflect.apply(original,InferenceSession,args);
   gpu.check();gpu.ready();return session;
  }catch(error){
   gpu.fail();gpu.release();
   throw error;
  }
 }) as typeof InferenceSession.create;
}
