import {test,expect} from '@playwright/test';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';

async function delayedVideo(){
 const require=createRequire(import.meta.url);
 const corePath='../../node_modules/@ffmpeg/core/dist/umd/ffmpeg-core';
 const previous=globalThis.self;
 try{
  globalThis.self={location:{href:'file:///worker.js'}};
  const core=await require(corePath+'.js')({wasmBinary:readFileSync(new URL(corePath+'.wasm',import.meta.url))});
  const pcm=Int16Array.from({length:35*16000},(_,i)=>(i*97)%20011-10000);
  core.FS.writeFile('/pcm',new Uint8Array(pcm.buffer));
  core.FS.writeFile('/video',new Uint8Array(16*16*3*36));
  core.exec('-loglevel','error','-f','rawvideo','-pixel_format','rgb24','-video_size','16x16','-framerate','1','-i','/video',
   '-itsoffset','0.5','-f','s16le','-ar','16000','-ac','1','-i','/pcm','-c:v','mpeg4','-c:a','pcm_s16le','/clip.mov');
  expect(core.ret).toBe(0);
  return Buffer.from(core.FS.readFile('/clip.mov')).toString('base64');
 }finally{globalThis.self=previous}
}
test('MOV audio offset is preserved across seeks and overlapping ASR windows',async({page})=>{
 await page.goto('/tests/e2e/harness.html');
 const report=await page.evaluate(async data=>{
  const {openFfmpegStreamedAudio}=await import('/src/ffmpegStreamedAudio.ts');
  const file=new File([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],'clip.mov');
  const audio=await openFfmpegStreamedAudio(file);
  try{
   const first=await audio.read({start:0,end:480000,first:true,last:false});
   const second=await audio.read({start:400000,end:audio.length,first:false,last:true});
   return {length:audio.length,silent:first.slice(0,8000).every(v=>v===0),start:first[8000],
    overlap:first.slice(400000).every((v,i)=>v===second[i])};
  }finally{audio.close()}
 },await delayedVideo());
 expect(report).toEqual({length:568000,silent:true,start:-10000/32768,overlap:true});
});
