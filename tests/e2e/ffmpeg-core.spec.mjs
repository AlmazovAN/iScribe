import {test,expect} from '@playwright/test';

test('DEC-01 real FFmpeg decodes a synthetic stereo WAV to mono 16 kHz PCM',async({page})=>{
 await page.goto('/tests/e2e/harness.html');
 const result=await page.evaluate(async()=>{
  const {decodeFfmpegAudio}=await import('/src/ffmpegDecoder.ts');
  const rate=48000,frames=4800,channels=2,bytes=frames*channels*2;
  const wav=new ArrayBuffer(44+bytes),v=new DataView(wav);
  const tag=(at,value)=>{for(let i=0;i<value.length;i++)v.setUint8(at+i,value.charCodeAt(i));};
  tag(0,'RIFF');v.setUint32(4,36+bytes,true);tag(8,'WAVE');tag(12,'fmt ');
  v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,channels,true);
  v.setUint32(24,rate,true);v.setUint32(28,rate*channels*2,true);
  v.setUint16(32,channels*2,true);v.setUint16(34,16,true);tag(36,'data');v.setUint32(40,bytes,true);
  for(let i=0;i<frames;i++)for(let c=0;c<channels;c++)v.setInt16(44+(i*channels+c)*2,Math.round(10000*Math.sin(i*2*Math.PI*440/rate)),true);
  const pcm=await decodeFfmpegAudio(new File([wav],'synthetic.wav',{type:'audio/wav'}));
  return {length:pcm.length,peak:Math.max(...pcm.map(Math.abs)),finite:pcm.every(Number.isFinite)};
 });
 expect(result.length).toBe(1600);expect(result.finite).toBe(true);
 expect(result.peak).toBeGreaterThan(0.1);expect(result.peak).toBeLessThan(0.6);
});
test('DEC-01 real FFmpeg rejects invalid compressed input',async({page})=>{
 await page.goto('/tests/e2e/harness.html');
 const result=await page.evaluate(async()=>{
  const {decodeFfmpegAudio}=await import('/src/ffmpegDecoder.ts');
  try{await decodeFfmpegAudio(new File(['not an audio stream'],'synthetic.mp3'));return 'unexpected success';}
  catch(error){return {message:String(error.message),details:error.diagnostic?.details,errorLines:error.diagnostic?.errorLines};}
 });
 expect(result.message.toLowerCase()).toContain('не удалось декодировать');
 expect(result.errorLines).toBeGreaterThan(0);
 expect(result.details.length).toBeGreaterThan(0);
});

// Generated locally: FFmpeg 7.1.5 sine=440 Hz, 16kHz, 0.25s,
// libmp3lame 24k, no Xing/ID3. No user audio. Native reference 5184 PCM samples.
test('DEC-FIX real compressed MP3 decodes through the strict FFmpeg path',async({page})=>{
 await page.goto('/tests/e2e/harness.html');
 const result=await page.evaluate(async(encoded)=>{
  const {decodeFfmpegAudio}=await import('/src/ffmpegDecoder.ts');
  const bytes=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));
  try{const pcm=await decodeFfmpegAudio(new File([bytes],'synthetic.mp3',{type:'audio/mpeg'}));
   return {samples:pcm.length,finite:pcm.every(Number.isFinite),peak:Math.max(...pcm.map(Math.abs))};
  }catch(error){return {failure:error.failure,exitCode:error.exitCode,diagnostic:error.diagnostic};}
 },"//M4xAATuGaMP08YAAvW27cK9Xq9Xq9Xs79+rE4hioay3ibibjjIQaBoIYrGR4CAPg+D5/KOy5/lHTnT5zl/Ocv7un3ZQEwfPrD4IBiUAYPvkwQOZd/dy4Pg+D6AERSMBgQCAQCAAAANKWG///M4xBAZKY6tv5mgAv/faU/d+lSNNQwUMPp1kQemBEKFzIhUDFMQUFk4BiIgW9Gos4UEKCIb/jmjmk0RYi3/kyOaOaTRFiLf/mJdJkyLxeMf/8ul1IyMkQVZ/lgqCoiCoK3//+yRYyCZ41+G//M4xAoXUHocAd9AAADYBEYByBFGBYgExgWAImYPIJwmYlB+xp/4poYcmHjGE1A75gzAX6YAaCnmBPAG5gDQAWSgACFTvNxAkaruhWUuR/n9/Jq/0/bt/ptT/1e9C9dq1SAF///5P6oMWZMh//M4xAsVyHYcEs/4ZBMmIzvzAHwHIwEYDvMDHC1jEunSIyikO8MCiAzTKYiONXEzafzLoQBQpL9MlgacuVT21di59M/67Sn639n3/0/7SlyOu3bu3N6rPuQq///ldyFdqhHAHAASGDommIhG//M4xBIWEHYYAO/6gBkSjZpxmhjK7+4ZrYIoGDTgupnCcpq1AxkOUBjKC4KCwv2tRx3cjFOGdq7VTme/l7kXovau1Hya/o/XYm/tX5zoVaqwvPoqg/X/2hYwWADC4AAIHhoVQwnzIYCDPkIT//M4xBgYiNoUoO/mho0E4y7MF8NjIAqjCiwPEwLkFBMBGDvjACQUwUASwToDQIlw1yAFQtnu9evXvp689+q5M/uSv3p2re3aq/f5a5F+5vT8iuxLnFP11f//+wwMvej8DQAYwB4AkMBCASDA//M4xBQVsHYkAV9IABMC7MEbBjTC0xNExXFSBMt4BiDBtAQgwIgDqMB+BtDAUgJQwKoBeMAqAFiIAMTHXe64jJw9/9v//f////tT//97dqmwIIIIMIID//yzhaz2dextphgggYEYn9GwMVjg//M4xBwcEd6AVZugAB9MYXj4xYDDtQvabAZRODj5UAUbAMDyT/wt/C5sd4s//xKZEyHjNk//+UyDlc6Rc3//zpfN0S+bo///l83RL5uxfN3f/Lh4HwGHhO7//WHiY00lxpUhFKOS3f/gfswE//M4xAoVIHbBv8MQAszLszMYUBAjVVVVUCFPBUFQWfBUFQ7gqC2JQVBrBUFn4K0xKCwNPgqDQNPEoLA0HYKg0DT4LA0DWIgaPYiBrUDR7LA1xEe1A1yx5UxBTUUzLjEwMFVVVVVVVVVVVVVV");
 expect(result).toMatchObject({samples:5184,finite:true});
 expect(result.peak).toBeGreaterThan(0.01);
});

test('DEC-FRAME bounded recovery of a damaged synthetic MP3 preserves PCM duration',async({page})=>{
 await page.goto('/tests/e2e/harness.html');
 const result=await page.evaluate(async(encoded)=>{
  const {decodeFfmpegAudio}=await import('/src/ffmpegDecoder.ts');
  const {canRecoverFfmpegFrame}=await import('/src/decoderDiagnostics.ts');
  const original=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0)),damaged=new Uint8Array(original.length*6);
  for(let i=0;i<6;i++)damaged.set(original,i*original.length);
  const offset=original.length*2+108*4+4;damaged.fill(255,offset,offset+9);
  const file=new File([damaged],'synthetic-damaged.mp3',{type:'audio/mpeg'});

  // Diagnostic-only replay of the exact fixed synthetic fixture using the
  // production worker/arguments. Raw stderr stays inside this test worker.
  async function probeFixture(){
   const {ffmpegWorkerAssets}=await import('/src/ffmpegDecoder.ts');
   const {default:source}=await import('/src/ffmpegWorker.js?raw');
   const assets=ffmpegWorkerAssets(source);
   function installFixtureCollector(){
    const allowed=new Set('a audio abort aborted actually allocation already argument at backstep bad bit bitrate bits block buffer called cannot channel channels code codec coded compressed conceal concealment conversion corrupt corrupted count data decoder decoding detected discarded discontinuity done eof error errors exit failed fatal file filter frame frames found header huffman illegal incomplete index input invalid last layer length limit low main memory message missing native new no non not number of old on option out output overread packet packets padding parsing pcm processing rate read reading received repeated reservoir resample resampler return sample samples side size skip skipped small stream streams submitting sync task terminating thread time timestamp too type unexpected unknown unknownword unsupported values while with writing wrong'.split(' '));
    const create=globalThis.createFfmpegErrorCollector;
    globalThis.createFfmpegErrorCollector=function(){
     const collector=create();let index=0;
     return {snapshot:collector.snapshot,observe(event){
      collector.observe(event);
      if(event?.type!=='stderr'||typeof event.message!=='string'||!event.message.trim()||index>=20)return;
      const clean=event.message.slice(0,512).toLowerCase().replace(/\[[^\]\r\n]{1,120}\]/g,' ').replace(/0x[0-9a-f]+/g,' ').replace(/[a-z0-9_./\\:-]+[\\/][a-z0-9_./\\:-]+/g,' ');
      const tokens=(clean.match(/[a-z]+|[0-9]+/g)??[]).slice(0,48).map(word=>allowed.has(word)||/^[0-9]{1,6}$/.test(word)?word:'unknownword');
      self.postMessage({kind:'fixture-stderr',index:++index,message:tokens.join(' ')||'unknownword'});
     }};
    };
   }
   const url=URL.createObjectURL(new Blob([assets.script,';\n('+installFixtureCollector.toString()+')();'],{type:'text/javascript'}));
   let worker;
   try{
    worker=new Worker(url);
    return await new Promise(resolve=>{
     const lines=[];let settled=false;
     const finish=()=>{if(settled)return;settled=true;clearTimeout(timer);resolve(lines);};
     const timer=setTimeout(finish,30000);
     worker.onmessage=({data})=>{
      if(data?.kind==='fixture-stderr'){if(lines.length<20)lines.push({index:data.index,message:data.message});}
      else finish();
     };
     worker.onerror=finish;worker.onmessageerror=finish;
     try{worker.postMessage({file,...assets.input,maxSamples:57600000,frameRecovery:true});}catch{finish();}
    });
   }finally{worker?.terminate();URL.revokeObjectURL(url);}
  }
  let eligible=false,strictDiagnostic;
  try{await decodeFfmpegAudio(file);}catch(error){eligible=canRecoverFfmpegFrame(error);strictDiagnostic=error.diagnostic;}
  if(!eligible)return {eligible,strictDiagnostic,diagnostic:strictDiagnostic};
  try{
   let recovered;
   const pcm=await decodeFfmpegAudio(file,undefined,{expectedSamples:31104,onRecovered:d=>{recovered=d;}});
   return {eligible,samples:pcm.length,finite:pcm.every(Number.isFinite),recovered};
  }catch(error){let probe=[];try{probe=await probeFixture();}catch{/* do not hide the original failure */}return {eligible,failure:error.failure,exitCode:error.exitCode,actualSamples:error.recoverySamples?.actual,diagnostic:error.diagnostic,probe};}
 },"//M4xAATuGaMP08YAAvW27cK9Xq9Xq9Xs79+rE4hioay3ibibjjIQaBoIYrGR4CAPg+D5/KOy5/lHTnT5zl/Ocv7un3ZQEwfPrD4IBiUAYPvkwQOZd/dy4Pg+D6AERSMBgQCAQCAAAANKWG///M4xBAZKY6tv5mgAv/faU/d+lSNNQwUMPp1kQemBEKFzIhUDFMQUFk4BiIgW9Gos4UEKCIb/jmjmk0RYi3/kyOaOaTRFiLf/mJdJkyLxeMf/8ul1IyMkQVZ/lgqCoiCoK3//+yRYyCZ41+G//M4xAoXUHocAd9AAADYBEYByBFGBYgExgWAImYPIJwmYlB+xp/4poYcmHjGE1A75gzAX6YAaCnmBPAG5gDQAWSgACFTvNxAkaruhWUuR/n9/Jq/0/bt/ptT/1e9C9dq1SAF///5P6oMWZMh//M4xAsVyHYcEs/4ZBMmIzvzAHwHIwEYDvMDHC1jEunSIyikO8MCiAzTKYiONXEzafzLoQBQpL9MlgacuVT21di59M/67Sn639n3/0/7SlyOu3bu3N6rPuQq///ldyFdqhHAHAASGDommIhG//M4xBIWEHYYAO/6gBkSjZpxmhjK7+4ZrYIoGDTgupnCcpq1AxkOUBjKC4KCwv2tRx3cjFOGdq7VTme/l7kXovau1Hya/o/XYm/tX5zoVaqwvPoqg/X/2hYwWADC4AAIHhoVQwnzIYCDPkIT//M4xBgYiNoUoO/mho0E4y7MF8NjIAqjCiwPEwLkFBMBGDvjACQUwUASwToDQIlw1yAFQtnu9evXvp689+q5M/uSv3p2re3aq/f5a5F+5vT8iuxLnFP11f//+wwMvej8DQAYwB4AkMBCASDA//M4xBQVsHYkAV9IABMC7MEbBjTC0xNExXFSBMt4BiDBtAQgwIgDqMB+BtDAUgJQwKoBeMAqAFiIAMTHXe64jJw9/9v//f////tT//97dqmwIIIIMIID//yzhaz2dextphgggYEYn9GwMVjg//M4xBwcEd6AVZugAB9MYXj4xYDDtQvabAZRODj5UAUbAMDyT/wt/C5sd4s//xKZEyHjNk//+UyDlc6Rc3//zpfN0S+bo///l83RL5uxfN3f/Lh4HwGHhO7//WHiY00lxpUhFKOS3f/gfswE//M4xAoVIHbBv8MQAszLszMYUBAjVVVVUCFPBUFQWfBUFQ7gqC2JQVBrBUFn4K0xKCwNPgqDQNPEoLA0HYKg0DT4LA0DWIgaPYiBrUDR7LA1xEe1A1yx5UxBTUUzLjEwMFVVVVVVVVVVVVVV");
 // CI-08: emit only fixed synthetic-fixture numeric fields and closed codes.
 const failureCodes=['runtime','asset','initialize','worker','timeout','decode','coverage','length','workerfs','probe','probe-exit','probe-json','probe-metadata','timeline','duration','window','protocol','recovery-rejected'];
 const detailCodes=['input-protocol','unsupported-codec','missing-audio','memory','command-option','damaged-frame','invalid-container','io','other'];
 const count=(n,max,min=0)=>Number.isInteger(n)&&n>=min&&n<=max?String(n):'na';
 const diag=result.diagnostic??result.recovered;
 const mask=Array.isArray(diag?.details)?detailCodes.reduce((m,code,i)=>diag.details.includes(code)?m+(1<<i):m,0):undefined;
 const failure=result.samples!==undefined?'none':failureCodes.includes(result.failure)?result.failure:'unknown';
 const finite=typeof result.finite==='boolean'?Number(result.finite):'na';
 console.log('ISCRIBE_DEC_FRAME_V1 eligible='+Number(result.eligible===true)+' failure='+failure+' exit='+count(result.exitCode,255,-255)+' expected=31104 actual='+count(result.samples??result.actualSamples,57600000)+' finite='+finite+' errorLines='+count(diag?.errorLines,10000)+' detailMask='+count(mask,511));
 for(const line of result.probe??[])console.log('ISCRIBE_DEC_SYNTHETIC_V1 index='+line.index+' message='+line.message);
 expect(result).toMatchObject({eligible:true,samples:31104,finite:true,recovered:{details:['damaged-frame']}});
});

test('MP3 stream removes gaps and a partial tail and survives core renewal',async({page})=>{
 await page.goto('/tests/e2e/harness.html');
 const result=await page.evaluate(async()=>{
  const {openFfmpegStreamedAudio}=await import('/src/ffmpegStreamedAudio.ts');
  // MPEG-1 Layer III, 48 kHz, 320 kbps, silent frames with empty reservoirs.
  const frame=new Uint8Array(960);
  frame.set([255,251,228,100]);
  const run=new Blob(Array(100).fill(frame));
  const file=new File([run,'recorder metadata',run,frame.slice(0,200)],'synthetic.mp3');
  const audio=await openFfmpegStreamedAudio(file);
  try{
   for(let i=0;i<34;i++){
    const pcm=await audio.read({start:0,end:audio.length,first:true,last:true});
    if(pcm.length!==76800||!pcm.every(Number.isFinite))throw Error('Incomplete PCM');
   }
   return [audio.repaired,audio.length];
  }finally{audio.close()}
 });
 expect(result).toEqual([true,76800]);
});
