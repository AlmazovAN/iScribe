import {InferenceSession,Tensor,env} from 'onnxruntime-web/webgpu';
import {createAsrGpu} from './asrGpu';
import {gigaFiles} from './gigaFiles';
import {openWeights} from './gigaStorage';
import {emptyGigaGpuProbe,type GigaGpuProbeReport,type GigaGpuProbeStage} from '../performance/gigaGpuProbe';

type Graph='encoder'|'decoder'|'joint';
type Feeds=Record<string,Tensor>;
const files=gigaFiles['gigaam-v4-rnnt'];
const where=(tensor:Tensor|undefined):GigaGpuProbeStage['location']=>!tensor?'none':tensor.location==='gpu-buffer'?'gpu-buffer':tensor.location==='cpu'?'cpu':'other';
const scalar=(x:number)=>new Tensor('int64',BigInt64Array.of(BigInt(x)),[1,1]);
const size=(tensor:Tensor)=>tensor.dims.reduce((a,b)=>a*b,1);
// Invoked only in a dedicated, disposable Worker. No network, user PCM,
// production session changes or storage writes. One synthetic graph run each
// with strict fallback requested first; one ordinary-provider retry if needed.
export async function probeGigaGpu(high:boolean):Promise<GigaGpuProbeReport>{
 const report=emptyGigaGpuProbe(high?'high-performance':'low-power');
 env.wasm.numThreads=1;env.wasm.proxy=false;
 let cache:Awaited<ReturnType<typeof openWeights>>|undefined;
 let owner:Awaited<ReturnType<typeof createAsrGpu>>|undefined;
 const buffers:GPUBuffer[]=[];
 let active:GigaGpuProbeStage|undefined;
 try{
  cache=await openWeights();
  for(const f of Object.values(files))if(!await cache.has(f)){report.status='cache-missing';return report}
  owner=await createAsrGpu(report.requested,o=>{if(o.actualPreference)report.actual=o.actualPreference});
  const device=owner.device;
  if(device.features.has('timestamp-query'))try{
   env.webgpu.profiling={mode:'default',ondata:data=>{
    if(!active||active.kernelEvents===null)return;
    active.kernelEvents++;
    const kind=(data as {kernelType?:unknown}).kernelType;
    if(typeof kind==='string'&&/^[A-Za-z0-9_.:-]{1,48}$/.test(kind)&&active.kernelTypes.length<24&&!active.kernelTypes.includes(kind))active.kernelTypes.push(kind);
   }};
  }catch{/* Callback support is optional. */}
  const profiling=device.features.has('timestamp-query')&&env.webgpu.profiling?.mode==='default';
  const allocate=(bytes:number,usage=GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC|GPUBufferUsage.COPY_DST)=>{
   const buffer=device.createBuffer({size:Math.ceil(bytes/16)*16,usage});buffers.push(buffer);return buffer;
  };
  const upload=(data:Float32Array)=>{const buffer=allocate(data.byteLength);device.queue.writeBuffer(buffer,0,data.buffer as ArrayBuffer,data.byteOffset,data.byteLength);return buffer};
  const gpuTensor=(buffer:GPUBuffer,dims:number[])=>Tensor.fromGpuBuffer(buffer,{dataType:'float32',dims});
  const dispatch=async(code:string,source:GPUBuffer,target:GPUBuffer,groups:number)=>{
   device.pushErrorScope('validation');
   let validationError:GPUError|null=null;
   try{
    const pipeline=await device.createComputePipelineAsync({layout:'auto',compute:{module:device.createShaderModule({code}),entryPoint:'main'}});
    const group=device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries:[{binding:0,resource:{buffer:source}},{binding:1,resource:{buffer:target}}]});
    const command=device.createCommandEncoder(),pass=command.beginComputePass();
    pass.setPipeline(pipeline);pass.setBindGroup(0,group);pass.dispatchWorkgroups(groups);pass.end();
    device.queue.submit([command.finish()]);await device.queue.onSubmittedWorkDone();
   }finally{validationError=await device.popErrorScope()}
   if(validationError)throw new Error('Probe GPU validation failed');
   owner!.check();
  };
  async function argmax(buffer:GPUBuffer,n:number){
   if(!Number.isSafeInteger(n)||n<1||n>65536)throw new Error('Invalid logits shape');
   const out=allocate(4,GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC);
   const readback=allocate(4,GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ);
   await dispatch(`@group(0) @binding(0) var<storage,read> x:array<f32>;
@group(0) @binding(1) var<storage,read_write> y:array<u32>;
@compute @workgroup_size(1) fn main(){var best:u32=0u;for(var i:u32=1u;i<${n}u;i=i+1u){if(x[i]>x[best]){best=i;}}y[0]=best;}`,buffer,out,1);
   const command=device.createCommandEncoder();command.copyBufferToBuffer(out,0,readback,0,4);device.queue.submit([command.finish()]);
   await readback.mapAsync(GPUMapMode.READ);try{return new Uint32Array(readback.getMappedRange(0,4))[0]}finally{readback.unmap()}
  }
  async function graph(key:Graph,locations:Record<string,'gpu-buffer'|'cpu'>,feeds:(session:InferenceSession)=>Feeds,consume:(outputs:InferenceSession.OnnxValueMapType)=>Promise<void>){
   const stage=report.stages[key],started=performance.now();
   let bytes:Uint8Array<ArrayBuffer>|undefined;
   active=stage;stage.kernelEvents=profiling?0:null;
   try{
    const file=files[key];bytes=new Uint8Array(file.size);
    stage.failure='cache';
    if(!await cache!.read(file,bytes))throw new Error('Missing cached weight');
    const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
    if(hash!==file.hash)throw new Error('Invalid cached weight');
    for(const strict of [true,false]){
     let session:InferenceSession|undefined,input:Feeds|undefined,output:InferenceSession.OnnxValueMapType|undefined;
     try{
      owner!.check();stage.failure='create';
      session=await InferenceSession.create(bytes,{executionProviders:[{name:'webgpu',device}],graphOptimizationLevel:'all',enableCpuMemArena:false,preferredOutputLocation:locations,
       ...(strict?{extra:{session:{disable_cpu_ep_fallback:'1'}}}:{})});
      stage.failure='inputs';input=feeds(session);
      stage.failure='run';output=await session.run(input);await device.queue.onSubmittedWorkDone();owner!.check();
      if(strict)stage.strict='passed';
      stage.run='passed';stage.failure=null;
      // A failure in tensor chaining/readback is separate from graph execution.
      try{await consume(output)}catch{stage.failure='readback'}
      return;
     }catch{if(strict)stage.strict='failed';stage.run='failed'}
     finally{
      for(const tensor of Object.values(output??{}))tensor.dispose();
      for(const tensor of Object.values(input??{}))tensor.dispose();
      await session?.release();
     }
    }
   }catch{stage.run='failed'}
   finally{(bytes?.buffer as (ArrayBuffer&{transfer?:(size:number)=>ArrayBuffer})|undefined)?.transfer?.(0);stage.elapsedMs=performance.now()-started;active=undefined}
  }
  let frame:GPUBuffer|undefined,width=0,decoded:GPUBuffer|undefined;
  await graph('encoder',{encoded:'gpu-buffer',encoded_len:'cpu'},()=>({audio_signal:new Tensor('float32',new Float32Array(64*99).fill(Math.log(1e-9)),[1,64,99]),length:new Tensor('int64',BigInt64Array.of(99n),[1])}),async out=>{
   const enc=out.encoded;report.stages.encoder.location=where(enc);width=enc.dims[1];
   const stride=enc.dims[2];
   if(enc.location!=='gpu-buffer'||!Number.isSafeInteger(width)||width<1||width>4096||!Number.isSafeInteger(stride)||stride<1||enc.type!=='float32')return;
   const candidate=allocate(width*4);
   await dispatch(`@group(0) @binding(0) var<storage,read> x:array<f32>;
@group(0) @binding(1) var<storage,read_write> y:array<f32>;
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) id:vec3<u32>){if(id.x<${width}u){y[id.x]=x[id.x*${stride}u];}}`,enc.gpuBuffer,candidate,Math.ceil(width/64));
   frame=candidate;report.encoderFrameGpu=true;
  });
  const vocab=new Uint8Array(files.vocab.size);
  if(!await cache.read(files.vocab,vocab))throw new Error('Missing vocab');
  const vocabHash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',vocab)),b=>b.toString(16).padStart(2,'0')).join('');
  if(vocabHash!==files.vocab.hash)throw new Error('Invalid vocab');
  const blank=new TextDecoder().decode(vocab).trimEnd().split(/\r?\n/).findIndex(line=>line.slice(0,line.lastIndexOf(' '))==='<blk>');
  if(blank<0)throw new Error('Invalid vocab');
  await graph('decoder',{dec:'gpu-buffer',h:'gpu-buffer',c:'gpu-buffer'},session=>{
   // Recurrent graph result names are the same names consumed by production.
   // Request the real names h/c; CPU token ID is intentionally unchanged.
   void session;
   return {x:scalar(blank),'h.1':gpuTensor(upload(new Float32Array(320)),[1,1,320]),'c.1':gpuTensor(upload(new Float32Array(320)),[1,1,320])};
  },async out=>{
   const dec=out.dec;report.stages.decoder.location=where(dec);
   report.decoderStateGpu=where(out.h)==='gpu-buffer'&&where(out.c)==='gpu-buffer';
   if(dec.location!=='gpu-buffer'||dec.type!=='float32'||size(dec)!==320)return;
   const buffer=allocate(320*4);device.pushErrorScope('validation');
   let validationError:GPUError|null=null;
   try{const command=device.createCommandEncoder();command.copyBufferToBuffer(dec.gpuBuffer,0,buffer,0,320*4);device.queue.submit([command.finish()]);await device.queue.onSubmittedWorkDone()}
   finally{validationError=await device.popErrorScope()}
   if(validationError)throw new Error('Probe GPU copy failed');
   owner!.check();decoded=buffer;report.decoderVectorGpu=true;
  });
  const a=report.stages.argmax;active=a;const argStarted=performance.now();
  try{report.syntheticArgmax=(await argmax(upload(Float32Array.of(1,3,3,0)),4))===1;a.run=report.syntheticArgmax?'passed':'failed';a.location='gpu-buffer'}catch{a.run='failed';a.failure='run';report.syntheticArgmax=false}finally{a.elapsedMs=performance.now()-argStarted;active=undefined}
  await graph('joint',{joint:'gpu-buffer'},session=>{
   const meta=session.inputMetadata[session.inputNames.indexOf('enc')] as {shape?:readonly (string|number)[]}|undefined;
   const w=width||Number(meta?.shape?.[1]);
   if(!Number.isSafeInteger(w)||w<1||w>4096)throw new Error('Unknown encoder width');
   report.jointEncoderInput=frame?'real-gpu':'synthetic-gpu';report.jointDecoderInput=decoded?'real-gpu':'synthetic-gpu';
   return {enc:gpuTensor(frame??upload(new Float32Array(w)),[1,w,1]),dec:gpuTensor(decoded??upload(new Float32Array(320)),[1,320,1])};
  },async out=>{
   const logits=out.joint;report.stages.joint.location=where(logits);
   if(logits.location!=='gpu-buffer'||logits.type!=='float32')return;
   const best=await argmax(logits.gpuBuffer,size(logits));
   // Deliberate validation readback only: no logits in the report.
   const values=await logits.getData() as Float32Array;let expected=0;
   for(let i=1;i<values.length;i++)if(values[i]>values[expected])expected=i;
   report.jointArgmaxMatchesReadback=best===expected;
  });
  report.status='completed';return report;
 }catch{report.status=owner?'error':'unavailable';return report}
 finally{
  for(const buffer of buffers)try{buffer.destroy()}catch{/* disposable Worker */}
  owner?.release();cache?.close();
 }
}
