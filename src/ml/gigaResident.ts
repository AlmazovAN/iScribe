import {InferenceSession,Tensor} from 'onnxruntime-web/webgpu';
import type {GigaComputeObservation} from '../performance/gigaCompute';

export type GigaToken={piece:string;time:number};
type Owner={device:GPUDevice;check:()=>void};
const scalar=(x:number)=>new Tensor('int64',BigInt64Array.of(BigInt(x)),[1,1]);
const gpuTensor=(buffer:GPUBuffer,dims:number[])=>Tensor.fromGpuBuffer(buffer,{dataType:'float32',dims});
const size=(tensor:Tensor)=>tensor.dims.reduce((a,b)=>a*b,1);
function requireGpu(t:Tensor|undefined,n:number):Tensor{
 if(!t||t.location!=='gpu-buffer'||t.type!=='float32'||size(t)!==n)throw new Error('GigaAM resident tensor shape/location');
 return t;
}
export function sameGigaTokens(a:readonly GigaToken[],b:readonly GigaToken[]){
 return a.length===b.length&&a.every((t,i)=>t.piece===b[i].piece&&t.time===b[i].time);
}
// First maximum, including equal scores and NaN behavior of the CPU loop.
export function gigaResidentSlower(residentMs:number,referenceMs:number){
 return residentMs>referenceMs*1.2&&residentMs-referenceMs>150;
}
export function gigaArgmaxShader(n:number){
 if(!Number.isSafeInteger(n)||n<1||n>65536)throw new Error('Invalid vocabulary size');
 return `@group(0) @binding(0) var<storage,read> x:array<f32>;
@group(0) @binding(1) var<storage,read_write> y:array<u32>;
var<workgroup> scores:array<f32,64>;
var<workgroup> ids:array<u32,64>;
@compute @workgroup_size(64) fn main(@builtin(local_invocation_index) lane:u32){
 var best:u32=0u;var score:f32=x[0];
 for(var i:u32=lane;i<${n}u;i=i+64u){
  let v=x[i];if(v>score||(v==score&&i<best)){best=i;score=v;}
 }
 scores[lane]=score;ids[lane]=best;workgroupBarrier();
 for(var span:u32=32u;span>0u;span=span/2u){
  if(lane<span){
   let other=lane+span;
   if(scores[other]>scores[lane]||(scores[other]==scores[lane]&&ids[other]<ids[lane])){
    scores[lane]=scores[other];ids[lane]=ids[other];
   }
  }
  workgroupBarrier();
 }
 if(lane==0u){y[0]=ids[0];}
}`;
}

export async function createGigaResident(owner:Owner,decoderBytes:Uint8Array,jointBytes:Uint8Array,vocab:readonly string[],blank:number){
 const {device,check}=owner;
 let decoder:InferenceSession|undefined,joint:InferenceSession|undefined;
 const create=(bytes:Uint8Array,locations:Record<string,'gpu-buffer'>,strict=false)=>InferenceSession.create(bytes,{
  executionProviders:[{name:'webgpu',device}],graphOptimizationLevel:'all',enableCpuMemArena:false,preferredOutputLocation:locations,
  ...(strict?{extra:{session:{disable_cpu_ep_fallback:'1'}}}:{})
 });
 const release=async()=>{try{await decoder?.release()}catch{/* A lost device can invalidate release. */}try{await joint?.release()}catch{/* Ditto. */}};
 try{
  decoder=await create(decoderBytes,{dec:'gpu-buffer',h:'gpu-buffer',c:'gpu-buffer'},true);
  joint=await create(jointBytes,{joint:'gpu-buffer'});
  const pipeline=await device.createComputePipelineAsync({layout:'auto',compute:{module:device.createShaderModule({code:gigaArgmaxShader(vocab.length)}),entryPoint:'main'}});
  check();
  // One transpose per window; subsequent frames use contiguous GPU-to-GPU copies.
  let transposePipeline:GPUComputePipeline|undefined,transposeShape='';
  const run=async(encoded:Tensor,frames:number,profile:GigaComputeObservation):Promise<GigaToken[]>=>{
   const width=encoded.dims[1],stride=encoded.dims[2],n=width*stride;
   if(encoded.dims.length!==3||encoded.dims[0]!==1||!Number.isSafeInteger(width)||width<1||width>4096||!Number.isSafeInteger(stride)||stride<1||frames<0||frames>stride||!Number.isSafeInteger(frames))throw new Error('Invalid encoder dimensions');
   requireGpu(encoded,n);
   const buffers:GPUBuffer[]=[];
   const allocate=(bytes:number,usage:number)=>{const b=device.createBuffer({size:Math.ceil(bytes/16)*16,usage});buffers.push(b);return b};
   const storage=GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC|GPUBufferUsage.COPY_DST;
   let h:Tensor|undefined,c:Tensor|undefined,dec:Tensor|undefined,decOriginal:Tensor|undefined,enc:Tensor|undefined;
   device.pushErrorScope('validation');
   try{
    check();
    const transposed=allocate(n*4,storage),frame=allocate(width*4,storage),out=allocate(4,storage),readback=allocate(4,GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ);
    h=gpuTensor(allocate(320*4,storage),[1,1,320]);c=gpuTensor(allocate(320*4,storage),[1,1,320]);
    enc=gpuTensor(frame,[1,width,1]);
    const shape=width+':'+stride;
    const transposeStart=performance.now();
    if(!transposePipeline||transposeShape!==shape){
     transposePipeline=await device.createComputePipelineAsync({layout:'auto',compute:{entryPoint:'main',module:device.createShaderModule({code:`@group(0) @binding(0) var<storage,read> x:array<f32>;
@group(0) @binding(1) var<storage,read_write> y:array<f32>;
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) id:vec3<u32>){let i=id.x;if(i<${n}u){let t=i/${width}u;let j=i%${width}u;y[i]=x[j*${stride}u+t];}}`})}});
     transposeShape=shape;
    }
    const transposeGroup=device.createBindGroup({layout:transposePipeline.getBindGroupLayout(0),entries:[{binding:0,resource:{buffer:encoded.gpuBuffer}},{binding:1,resource:{buffer:transposed}}]});
    const transposeCommand=device.createCommandEncoder(),transposePass=transposeCommand.beginComputePass();
    transposePass.setPipeline(transposePipeline);transposePass.setBindGroup(0,transposeGroup);transposePass.dispatchWorkgroups(Math.ceil(n/64));transposePass.end();device.queue.submit([transposeCommand.finish()]);
    profile.frameCopyMs+=performance.now()-transposeStart;
    const tokens:GigaToken[]=[];let last=blank;
    for(let t=0;t<frames;t++){
     const copyStart=performance.now(),copy=device.createCommandEncoder();
     copy.copyBufferToBuffer(transposed,t*width*4,frame,0,width*4);device.queue.submit([copy.finish()]);
     profile.frameCopyMs+=performance.now()-copyStart;
     for(let step=0;step<10;step++){
      if(!dec){
       const started=performance.now(),x=scalar(last);
       let result:InferenceSession.OnnxValueMapType;
       try{result=await decoder!.run({x,'h.1':h!,'c.1':c!})}finally{x.dispose()}
       try{
        const hn=requireGpu(result.h,320),cn=requireGpu(result.c,320),d=requireGpu(result.dec,320);
        dec=gpuTensor(d.gpuBuffer,[1,320,1]);decOriginal=d;
        h!.dispose();c!.dispose();h=hn;c=cn;
       }catch(error){for(const tensor of Object.values(result))tensor.dispose();throw error}
       profile.decoderMs+=performance.now()-started;profile.decoderCalls++;
      }
      const jointStart=performance.now(),result=await joint!.run({enc:enc!,dec:dec!});
      profile.jointMs+=performance.now()-jointStart;profile.jointCalls++;
      let best:number;
      try{
       const logits=requireGpu(result.joint,vocab.length);profile.logitValues+=vocab.length;
       const start=performance.now();
       const group=device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries:[{binding:0,resource:{buffer:logits.gpuBuffer}},{binding:1,resource:{buffer:out}}]});
       const command=device.createCommandEncoder(),pass=command.beginComputePass();
       pass.setPipeline(pipeline);pass.setBindGroup(0,group);pass.dispatchWorkgroups(1);pass.end();
       command.copyBufferToBuffer(out,0,readback,0,4);device.queue.submit([command.finish()]);
       await readback.mapAsync(GPUMapMode.READ);
       try{best=new Uint32Array(readback.getMappedRange(0,4))[0]}finally{readback.unmap()}
       check();if(best>=vocab.length)throw new Error('Invalid GPU token');
       profile.argmaxMs+=performance.now()-start;
      }finally{for(const tensor of Object.values(result))tensor.dispose()}
      if(best===blank)break;
      tokens.push({piece:vocab[best],time:t*.04});last=best;
      dec!.dispose();decOriginal?.dispose();dec=undefined;decOriginal=undefined;
     }
    }
    return tokens;
   }finally{
    try{const failure=await device.popErrorScope();if(failure)throw new Error('GigaAM resident GPU validation failed')}
    finally{enc?.dispose();h?.dispose();c?.dispose();dec?.dispose();decOriginal?.dispose();for(const b of buffers)b.destroy()}
   }
  };
  return {run,release};
 }catch(error){await release();throw error}
}
