import {expect,it,vi} from 'vitest';
import {runGigaPool,type GigaPool} from './gigaPool';
import type {QueueHost} from './asrQueue';

it('RM schedules one next PCM while both lanes run, with durable ordered publication',async()=>{
 const windows=Array.from({length:3},(_,i)=>({start:i*16000,end:(i+1)*16000,first:i===0,last:i===2}));
 const released:Array<()=>void>=[];
 const saved=new Set<number>(),published:number[]=[];
 const prefetch=vi.fn();
 const host:QueueHost={windows,first:0,check:()=>{},canAhead:async()=>false,
  read:async()=>new Float32Array(16000),
  save:async queue=>{for(const key of Object.keys(queue))saved.add(Number(key))},
  publish:async i=>{published.push(i)},
  infer:async i=>{
   expect(saved.has(i)).toBe(true);
   await new Promise<void>(resolve=>{released[i]=resolve});
   return {segments:[],elapsedMs:1};
  }
 };
 const pool:GigaPool={lanes:['webgpu','wasm'],end:3,canStart:()=>true,prefetch};
 const result=runGigaPool(host,pool);
 await vi.waitFor(()=>expect(prefetch).toHaveBeenCalledWith(2));
 expect(released.filter(Boolean)).toHaveLength(2);
 released[1]();
 await vi.waitFor(()=>expect(released[2]).toBeDefined());
 expect(published).toEqual([]);
 released[2]();released[0]();
 expect(await result).toBe(3);
 expect(published).toEqual([0,1,2]);
 expect(prefetch).toHaveBeenCalledTimes(1);
});
