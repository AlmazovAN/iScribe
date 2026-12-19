import {it,expect} from 'vitest';
import {speakerReader,serveSpeakerSource} from '../src/ml/speakerStream';
import {diarize} from '../node_modules/@yourdevice/engine/dist/diarize.js';

it('matches a whole-recording speaker pass across block boundaries and reuses bounded PCM',async()=>{
 const pcm=new Float32Array(95*16000);
 pcm.fill(1,32*16000,64*16000);
 const channel=new MessageChannel(),requests=[];
 const close=serveSpeakerSource(channel.port1,{length:pcm.length,read:async(start,end)=>{
  requests.push([start,end]);return pcm.slice(start,end);
 }},e=>{throw e});
 const segment=async()=>[[0,1]];
 const embed=async samples=>Float32Array.from(samples[0]?[0,1]:[1,0]);
 try{
  const expected=await diarize(pcm,segment,embed);
  const actual=await diarize(speakerReader(channel.port2,pcm.length),segment,embed);
  expect(actual).toEqual(expected);
  expect(actual.length).toBeGreaterThanOrEqual(3);
  expect(actual[0].speaker).toBe(actual.at(-1).speaker);
  expect(actual[0].speaker).not.toBe(actual[1].speaker);
  expect(requests.length).toBeLessThan(12);
  expect(requests.every(([a,b])=>b-a<=480000)).toBe(true);
 }finally{close();channel.port2.close()}
});

it('rejects short speaker reads without passing partial audio to inference',async()=>{
 const channel=new MessageChannel();
 let close;
 try{
  const failure=new Promise(resolve=>{
   close=serveSpeakerSource(channel.port1,{length:480000,read:async()=>new Float32Array(2)},resolve);
  });
  channel.port2.postMessage({start:0,end:160000});
  expect(await failure).toBeInstanceOf(Error);
 }finally{close();channel.port2.close()}
});
