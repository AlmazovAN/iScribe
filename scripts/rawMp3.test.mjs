import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {expect,it} from 'vitest';
class Reader{readAsArrayBuffer(bytes){return bytes}}
const index=runInNewContext(readFileSync(new URL('../src/rawMp3.js',import.meta.url),'utf8')+';indexRawMp3',{Blob,TextDecoder,FileReaderSync:Reader});
const frame=Buffer.alloc(960);
frame.set([255,251,228,100]);
const run=Buffer.concat(Array(100).fill(frame));
function scan(...parts){
 const bytes=Buffer.concat(parts);
 return index({size:bytes.length,slice:(a,b)=>bytes.subarray(a,b)});
}
it('joins complete frames and excludes a JSON trailer inside a frame',async()=>{
 const trailer=Buffer.from(JSON.stringify({data:'1'.repeat(2000)}));
 const audio=scan(run,Buffer.alloc(617),run,frame.subarray(0,908),trailer);
 expect(audio.length).toBe(76800);
 expect(Buffer.from(await audio.clean.arrayBuffer()).equals(Buffer.concat([run,run]))).toBe(true);
 const part=audio.window(50000,26800);
 expect(part.skip+26800).toBe(part.blob.size/960*384);
});
it('leaves clean, tagged, dependent and ambiguous inputs to FFmpeg',()=>{
 const dependent=Buffer.from(run);dependent[4]=1;
 const tagged=Buffer.from(run);tagged.write('Xing',36);
 for(const input of [[run],[tagged,Buffer.alloc(5)],[run,Buffer.alloc(5),dependent],[run,Buffer.alloc(66000),run],[Buffer.from('RIFF')]])
  expect(scan(...input)).toBeUndefined();
});
