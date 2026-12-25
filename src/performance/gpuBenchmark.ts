/// <reference types="@webgpu/types" />
// All timings are medians in milliseconds. Each pass writes observable output.
export async function benchmark(adapter:GPUAdapter,signal:AbortSignal){
 const timestamp=adapter.features.has('timestamp-query'),half=adapter.features.has('shader-f16');
 const device=await adapter.requestDevice({requiredFeatures:[...(timestamp?['timestamp-query' as const]:[]),...(half?['shader-f16' as const]:[])]});
 const stop=()=>device.destroy();
 signal.addEventListener('abort',stop);
 try{
  signal.throwIfAborted();
  device.pushErrorScope('validation');
  const bytes=4*1024*1024;
  const input=device.createBuffer({size:bytes,usage:GPUBufferUsage.STORAGE,mappedAtCreation:true});
  new Float32Array(input.getMappedRange()).fill(0.25);
  input.unmap();
  const output=device.createBuffer({size:bytes,usage:GPUBufferUsage.STORAGE});
  const querySet=timestamp?device.createQuerySet({type:'timestamp',count:2}):undefined;
  const resolve=timestamp?device.createBuffer({size:16,usage:GPUBufferUsage.QUERY_RESOLVE|GPUBufferUsage.COPY_SRC}):undefined;
  const read=timestamp?device.createBuffer({size:16,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST}):undefined;
  async function measure(body:string,groups:number,count=1,fp16=false){
   const code=`${fp16?'enable f16;':''}
    @group(0) @binding(0) var<storage,read> a:array<f32>;
    @group(0) @binding(1) var<storage,read_write> b:array<f32>;
    @compute @workgroup_size(64) fn main(@builtin(global_invocation_id) id:vec3u){
     let i=id.x; ${body}
    }`;
   const pipeline=await device.createComputePipelineAsync({layout:'auto',compute:{module:device.createShaderModule({code}),entryPoint:'main'}});
   const bind=device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries:[input,output].map((buffer,binding)=>({binding,resource:{buffer}}))});
   const samples:number[]=[];
   for(let round=0;round<6;round++){
    signal.throwIfAborted();
    const encoder=device.createCommandEncoder();
    const pass=encoder.beginComputePass(querySet?{timestampWrites:{querySet,beginningOfPassWriteIndex:0,endOfPassWriteIndex:1}}:{});
    pass.setPipeline(pipeline);pass.setBindGroup(0,bind);
    for(let j=0;j<count;j++)pass.dispatchWorkgroups(groups);
    pass.end();
    if(querySet&&resolve&&read){
     encoder.resolveQuerySet(querySet,0,2,resolve,0);
     encoder.copyBufferToBuffer(resolve,0,read,0,16);
    }
    const commands=encoder.finish(),start=performance.now();
    device.queue.submit([commands]);
    await device.queue.onSubmittedWorkDone();
    let ms=performance.now()-start;
    if(read){
     await read.mapAsync(GPUMapMode.READ);
     const times=new BigUint64Array(read.getMappedRange());
     const gpuMs=Number(times[1]-times[0])/1e6;
     read.unmap();
     if(gpuMs>0)ms=gpuMs;
    }
    if(round)samples.push(ms);
   }
   return samples.sort((a,b)=>a-b)[2];
  }
  const compute=(type:string)=>`var x=${type}(a[i]);for(var k=0;k<128;k++){x=fma(x,x,${type}(0.125));} b[i]=f32(x);`;
  const fp32=await measure(compute('f32'),4096);
  const fp16=half?await measure(compute('f16'),4096,1,true):null;
  const matrix=await measure('var x=0.0;for(var k=0u;k<256u;k++){x+=a[(i/256u)*256u+k]*a[65536u+k*256u+i%256u];} b[i]=x;',1024);
  const copy=await measure('b[i]=a[i];',16384,8);
  const dispatch=await measure('b[i]=a[i];',1,128);
  const parallel=await measure(compute('f32'),4096,2);
  if(await device.popErrorScope())throw Error('GPU validation');
  return {timestamp,fp32,fp16,matrix,copy,gbPerSecond:copy>0?16*bytes/copy/1e6:null,dispatchMs:dispatch/128,parallel};
 }finally{signal.removeEventListener('abort',stop);stop()}
}
