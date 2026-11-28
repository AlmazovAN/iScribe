import {expect,it} from 'vitest';
import {orderQueue,readQueueControl,nextQueueControl,nextQueueOrder,validQueueOrder} from './queueManager';
it('keeps the active job first and schedules high priority before normal, FIFO within levels',()=>{
 const jobs=[{id:'a',queueOrder:1},{id:'b',queueOrder:2},{id:'c',queueOrder:3,queuePriority:'high' as const},{id:'d',queueOrder:4,queuePriority:'high' as const}];
 expect(orderQueue(jobs,'a').map(x=>x.id)).toEqual(['a','c','d','b']);
 expect(orderQueue(jobs).map(x=>x.id)).toEqual(['c','d','a','b']);
 expect(jobs.map(x=>x.id)).toEqual(['a','b','c','d']);
});
it('filters malformed orders and breaks equal-order ties deterministically',()=>{
 const entries=[{id:'b',queueOrder:1},{id:'a',queueOrder:1},{id:'bad',queueOrder:NaN},{id:'none'},{id:'zero',queueOrder:0},{id:'frac',queueOrder:1.5}];
 expect(orderQueue(entries).map(x=>x.id)).toEqual(['a','b']);
 expect(validQueueOrder(Number.MAX_SAFE_INTEGER+1)).toBe(false);
});
it('normalizes missing priority and preserves original enqueue order after demotion',()=>{
 const entries=[{id:'a',queueOrder:1,queuePriority:'normal' as const},{id:'b',queueOrder:2,queuePriority:'normal' as const}];
 expect(orderQueue(entries).map(x=>x.id)).toEqual(['a','b']);
});
it('initializes absent control and advances revision only on actual change',()=>{
 const a=readQueueControl(undefined),b=nextQueueControl(a,true),c=nextQueueControl(b,false);
 expect(a).toEqual({revision:1,paused:false,serial:0});
 expect(b).toEqual({revision:1,paused:true,serial:1});
 expect(nextQueueControl(b,true)).toEqual(b);
 expect(c).toEqual({revision:1,paused:false,serial:2});
});
it('fails closed on corrupt control and safe integer overflow',()=>{
 for(const bad of [null,{}, {revision:2,paused:true,serial:0},{revision:1,paused:'yes',serial:0},{revision:1,paused:true,serial:-1}])expect(()=>readQueueControl(bad)).toThrow();
 expect(()=>nextQueueControl({revision:1,paused:false,serial:Number.MAX_SAFE_INTEGER},true)).toThrow();
 expect(nextQueueOrder(0)).toBe(1);expect(()=>nextQueueOrder(Number.MAX_SAFE_INTEGER)).toThrow();
});
