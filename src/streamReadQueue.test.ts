import {expect,it} from 'vitest';
import {StreamReadQueue} from './streamReadQueue';

it('prioritizes waiting Whisper reads and releases the decoder on speaker failure',async()=>{
 const reads=new StreamReadQueue(),order:string[]=[];
 let release!:()=>void;
 const first=reads.run(()=>new Promise<void>(resolve=>{release=resolve}),true);
 const speaker=reads.run(async()=>{order.push('speakers');throw Error('failed')},true);
 const whisper=reads.run(async()=>{order.push('whisper')});
 release();
 await Promise.all([first,whisper,expect(speaker).rejects.toThrow('failed')]);
 await reads.run(async()=>{order.push('next')});
 expect(order).toEqual(['whisper','speakers','next']);
});
