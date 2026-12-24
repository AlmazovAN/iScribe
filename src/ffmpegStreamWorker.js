// Windowed FFmpeg CLI, not a continuous libav decoding session.
// WORKERFS exposes the original immutable Blob to Emscripten on demand.
// Never copy the complete source into MEMFS, never upload media or logs.
const RATE=16000, MAX_WINDOW=30*RATE, TAIL_BEFORE=15*RATE, TAIL_LIMIT=45*RATE;
const INPUT='/source/input',OUTPUT='/window.pcm';
let audioIndex=0,offset=0;
let inputs,reads=0,indexed,core,length=0,sourceRate=0,busy=false;
function execute(fn){
 core.reset();
 try{return fn()}finally{core.reset()}
}
function removeOutput(){
 if(core.FS.analyzePath(OUTPUT).exists)core.FS.unlink(OUTPUT);
}
async function decode(start,count,id,allowShort=false){
 // Return PCM on the container clock, including only the requested part of a leading gap.
 if(offset>start){
  const gap=Math.min(count,offset-start);
  if(gap===count)return new ArrayBuffer(count*4);
  const rest=await decode(start+gap,count-gap,id,allowShort);
  const joined=new Uint8Array(gap*4+rest.byteLength);
  joined.set(new Uint8Array(rest),gap*4);
  return joined.buffer;
 }
 const warm=indexed?0:Math.max(offset,start-RATE);
 let skip=start-warm;
 if(indexed){
  const part=indexed.window(start,count);
  skip=part.skip;
  // Read only the bounded compressed window. Avoid repeated synchronous
  // WORKERFS reads across concatenated Blob segments.
  core.FS.writeFile(INPUT,new Uint8Array(await part.blob.arrayBuffer()));
 }
 let lastProgress=0;
 const errors=globalThis.createFfmpegErrorCollector();
 core.setLogger(errors.observe);
 core.setProgress(event=>{
  const time=Number(event.time);
  // Only monotonic media output is a heartbeat, not incoming messages.
  if(Number.isFinite(time)&&time>lastProgress&&time<=count/RATE*1e6+1e6){
   lastProgress=time;self.postMessage({id,kind:'progress',time});
  }
 });
 removeOutput();
 try{
  const args=['-hide_banner','-loglevel','error','-xerror','-threads','1'];
  // Before the first audio packet, read from the beginning without seeking.
 if(!indexed&&warm>offset&&warm>0)args.push('-ss',(warm/RATE).toFixed(7));
 else if(!indexed)skip=start-offset;
  args.push('-protocol_whitelist','file','-i',INPUT,'-map','0:a:'+audioIndex,'-vn','-sn','-dn',
   '-af','aresample=16000,atrim=start_sample='+skip+':end_sample='+(skip+count)+',asetpts=PTS-STARTPTS',
   '-t',(count/RATE).toFixed(7),'-ac','1','-ar','16000','-c:a','pcm_f32le','-f','f32le',OUTPUT);
  const status=execute(()=>core.exec(...args));
  if(status!==0)throw Object.assign(new Error('decode'),{exitCode:status,...errors.snapshot()});
  const bytes=core.FS.readFile(OUTPUT);
  const samples=bytes.byteLength/4;
  if(!Number.isSafeInteger(samples)||samples<=0||samples>count||(!allowShort&&samples!==count))
   throw new Error('coverage');
  // readFile returns independent bytes; keep ownership explicit.
  return Uint8Array.from(bytes).buffer;
 }finally{core.setProgress(()=>{});removeOutput();if(indexed)core.FS.unlink(INPUT)}
}
// core 0.12.10 has a known ffprobe success-status bug (#817).
// Only accept -1 when a fresh, complete, validated report exists and no
// error-level message was emitted. Do not waive FFmpeg decode exit codes.
function probeMetadata(){
 const output='/probe.json',fs=core.FS;
 let hadError=false,status;
 const errors=globalThis.createFfmpegErrorCollector();
 if(fs.analyzePath(output).exists)fs.unlink(output);
 core.setLogger(event=>{errors.observe(event);if(event.type==='stderr'&&event.message?.trim())hadError=true;});
 try{
  status=execute(()=>core.ffprobe('-v','error','-protocol_whitelist','file','-select_streams','a',
   '-show_entries','stream=duration,start_time,sample_rate:stream_disposition=default:format=duration,start_time','-of','json','-o',output,INPUT));
  if((status!==0&&status!==-1)||hadError)
   throw Object.assign(new Error('probe-exit'),{exitCode:status,...errors.snapshot()});
  if(!fs.analyzePath(output).exists||fs.stat(output).size<=0||fs.stat(output).size>65536)
   throw Object.assign(new Error('probe-json'),{exitCode:status});
  let metadata;
  try{metadata=JSON.parse(fs.readFile(output,{encoding:'utf8'}))}
  catch{throw Object.assign(new Error('probe-json'),{exitCode:status})}
  if(!metadata||!Array.isArray(metadata.streams)||metadata.streams.length<1||
    !metadata.streams[0]||typeof metadata.streams[0]!=='object')
   throw Object.assign(new Error('probe-metadata'),{exitCode:status});
  return metadata;
 }finally{
  core.setLogger(()=>{});
  if(fs.analyzePath(output).exists)fs.unlink(output);
 }
}
// Standalone supplies the core inline and a compressed Blob. Web supplies
// pinned same-origin URLs. Never depend on file:// cross-context Blob fetch.
async function initializeCore({coreURL,wasmURL,wasmBlob}){
 let wasmBinary;
 try{
  if(wasmBlob instanceof Blob){
   if(typeof self.createFFmpegCore!=='function')throw new Error('missing core');
   wasmBinary=new Uint8Array(await new Response(wasmBlob.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  }else{
   self.importScripts(coreURL);
   const response=await fetch(wasmURL);
   if(!response.ok||!response.body)throw new Error('missing wasm');
   wasmBinary=new Uint8Array(await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  }
 }catch{throw new Error('asset')}
 try{
  return await self.createFFmpegCore(wasmBlob instanceof Blob?{wasmBinary}:{
   wasmBinary,mainScriptUrlOrBlob:coreURL+'#'+btoa(JSON.stringify({wasmURL}))
  });
 }catch{throw new Error('initialize')}
}
async function initializeStream({coreURL,wasmURL,wasmBlob}){
 core=undefined;
 core=await initializeCore({coreURL,wasmURL,wasmBlob});
 const fs=core.FS,workerfs=fs.filesystems?.WORKERFS;
 if(!workerfs)throw new Error('workerfs');
 fs.mkdir('/source');
}
function mountSource(file){
 const fs=core.FS;
 fs.mount(fs.filesystems.WORKERFS,{blobs:[{name:'input',data:file}]},'/source');
}
async function open(request,id){

 inputs=request;
 const {file}=request;
 await initializeStream(request);
 indexed=globalThis.indexRawMp3(file);
 if(indexed){
  length=indexed.length;sourceRate=indexed.rate;
  const start=Math.max(0,length-TAIL_BEFORE);
  await decode(start,length-start,id);
  return {length,sourceRate,repaired:true};
 }
 mountSource(file);
 const metadata=probeMetadata();
 audioIndex=Math.max(0,metadata.streams.findIndex(s=>s?.disposition?.default===1));
 const stream=metadata.streams[audioIndex],format=metadata.format;
 sourceRate=Number(stream?.sample_rate);
 const positive=value=>Number.isFinite(Number(value))&&Number(value)>0;
 const estimate=Number(positive(stream?.duration)?stream.duration:format?.duration);
 // Seek relative to the container. Account for the track offset only once.
 const audioOrigin=Number(stream?.start_time),containerOrigin=Number(format?.start_time);
 offset=Number.isFinite(audioOrigin)&&Number.isFinite(containerOrigin)?Math.round((audioOrigin-containerOrigin)*RATE):0;
 if(!Number.isSafeInteger(offset))throw new Error('timeline');
 const estimatedSamples=Math.round(estimate*RATE)+(positive(stream.duration)?offset:0);
 if(estimatedSamples<=offset)throw new Error('timeline');
 if(!Number.isSafeInteger(estimatedSamples)||estimatedSamples<=0||
    Math.ceil(estimatedSamples/(25*RATE))>file.size||
    !Number.isInteger(sourceRate)||sourceRate<8000||sourceRate>384000)
  throw new Error('probe-metadata');
 // Container duration can include encoder padding or be an estimate (VBR).
 // Decode a bounded tail to find EOF on the selected audio track. Never
 // pad a short window or treat a fully filled tail budget as proven EOF.
 const tailStart=Math.max(0,offset,estimatedSamples-TAIL_BEFORE);
 const tail=await decode(tailStart,TAIL_LIMIT,id,true);
 const tailSamples=tail.byteLength/4;
 if(tailSamples>=TAIL_LIMIT)throw new Error('duration');
 length=tailStart+tailSamples;
 if(!Number.isSafeInteger(length)||length<=0||Math.ceil(length/(25*RATE))>file.size)
  throw new Error('duration');
 return {length,sourceRate};
}
async function renewCore(){
 await initializeStream(inputs);
 if(!indexed)mountSource(inputs.file);
 reads=0;
}
async function readWindow(start,count,id){
 // reset() clears CLI status but repeated calls can trap inside WASM.
 // Bound the lifetime of the heap without resetting the audio timeline.
 if(reads>=32)await renewCore();
 reads++;
 try{return await decode(start,count,id)}
 catch(error){
  if(!(error instanceof WebAssembly.RuntimeError))throw error;
  await renewCore();
  reads++;
  return decode(start,count,id);
 }
}
const knownErrors=new Set(['runtime','asset','initialize','workerfs','decode','coverage','probe','probe-exit','probe-json','probe-metadata','timeline','duration','window','protocol']);
self.onmessage=async({data:request})=>{
 const {id,kind}=request;
 if(busy){self.postMessage({id,kind:'error',code:'protocol'});return;}
 busy=true;
 try{
  if(kind==='open'&&!core){
   const metadata=await open(request,id);
   self.postMessage({id,kind:'opened',...metadata});
  }else if(kind==='read'&&core&&length){
   const {start,end}=request;
   if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||end>length||end<=start||end-start>MAX_WINDOW)
    throw new Error('window');
   const buffer=await readWindow(start,end-start,id);
   self.postMessage({id,kind:'pcm',buffer},[buffer]);
  }else throw new Error('protocol');
 }catch(error){
  const code=knownErrors.has(error?.message)?error.message:'runtime';
  const exitCode=Number.isInteger(error?.exitCode)&&error.exitCode>=-255&&error.exitCode<=255?error.exitCode:undefined;
  self.postMessage({id,kind:'error',code,exitCode,details:error?.details,errorLines:error?.errorLines});
 }finally{busy=false}
};
