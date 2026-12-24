import {expect,it,vi} from 'vitest';
import {features,words} from './gigaFeatures';
import * as storage from './gigaStorage';
import {gigaInfo,gigaSize,isGiga} from './giga';
import {gigaFiles} from './gigaFiles';

it('keeps GigaAM revisions and download sizes separate',()=>{
 expect(isGiga('whisper-small')).toBe(false);
 expect(isGiga('gigaam-v4-rnnt')).toBe(true);
 expect(gigaSize('gigaam-v4-rnnt')).toBe(257042472);
 expect(gigaSize('gigaam-multilingual-v2')).toBe(811534224);
});
it('requires every verified file before advertising offline readiness',async()=>{
 const id='gigaam-v4-rnnt';
 const files=Object.values(gigaFiles[id]);
 const match=vi.fn(async(f:{hash:string})=>files.some(file=>file.hash===f.hash));
 vi.spyOn(storage,'openWeights').mockResolvedValue({has:match,containsParts:vi.fn(),remove:vi.fn(),close:vi.fn(),read:vi.fn(),write:vi.fn(),invalidate:vi.fn()});
 try{
  expect((await gigaInfo(id)).cached).toBe(true);
  expect(match).toHaveBeenCalledTimes(4);
  match.mockResolvedValueOnce(false);
  expect((await gigaInfo(id)).cached).toBe(false);
 }finally{vi.restoreAllMocks()}
});
it('extracts uncentered 64-channel features with a finite silence floor',()=>{
 const {frames,data}=features(new Float32Array(16000));
 expect(frames).toBe(99);
 expect(data.length).toBe(64*frames);
 expect(data.every(x=>x===Math.fround(Math.log(1e-9)))).toBe(true);
});
it('joins sentence pieces and bounds word timestamps',()=>{
 const tokens=['▁При','вет',',','▁мир','!'].map((piece,i)=>({piece,time:i*.04}));
 expect(words(tokens,.18)).toEqual([{start:0,end:.12,text:'Привет,'},{start:.12,end:.18,text:'мир!'}]);
});
