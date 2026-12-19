import {afterEach,expect,it,vi} from 'vitest';
import {DEFAULT_ASR_IDLE_MS,DEFAULT_STREAM_DECODE_IDLE_MS,DEFAULT_STREAM_RESAMPLE_IDLE_MS,DEFAULT_STREAM_PCM_IDLE_MS,MAX_ASR_WINDOW_SAMPLES,StreamDecodeStalledError,WorkerStalledError,withActivityWatchdog} from './activityWatchdog';
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals()});
it('allows slow but responsive foreground inference without killing the worker',async()=>{
 vi.useFakeTimers();
 let done:(value:string)=>void=()=>{};
 const timeout=vi.fn(),promise=withActivityWatchdog<string>(()=>new Promise(()=>{}),{timeoutMs:100,pollMs:10,visibility:null,onTimeout:timeout});
 const stalled=expect(promise).rejects.toBeInstanceOf(WorkerStalledError);
 // Exercise heartbeat via a second, independently guarded task.
 let beat:()=>void=()=>{};
 const observed=withActivityWatchdog<string>(heartbeat=>{beat=heartbeat;return new Promise(resolve=>{done=resolve})},{timeoutMs:100,pollMs:10,visibility:null,onTimeout:timeout});
 for(let n=0;n<5;n++){await vi.advanceTimersByTimeAsync(70);beat()}
 done('ok');
 await expect(observed).resolves.toBe('ok');
 await stalled;
 expect(timeout).toHaveBeenCalledTimes(1);
});
it('pauses the idle clock in a hidden tab rather than treating throttling as a hang',async()=>{
 vi.useFakeTimers();
 let mode:Document['visibilityState']='visible',listener:()=>void=()=>{},done:(value:number)=>void=()=>{};
 const visibility={
  get visibilityState(){return mode},
  addEventListener:(_type:string,cb:EventListenerOrEventListenerObject)=>{listener=()=>{if(typeof cb==='function')cb(new Event('visibilitychange'))}},
  removeEventListener:()=>{}
 } as unknown as Pick<Document,'visibilityState'|'addEventListener'|'removeEventListener'>;
 const timeout=vi.fn();
 const result=withActivityWatchdog<number>(()=>new Promise(resolve=>{done=resolve}),{timeoutMs:100,pollMs:10,visibility,onTimeout:timeout});
 await vi.advanceTimersByTimeAsync(40);
 mode='hidden';listener();
 await vi.advanceTimersByTimeAsync(1000);
 expect(timeout).not.toHaveBeenCalled();
 mode='visible';listener();
 await vi.advanceTimersByTimeAsync(50);
 expect(timeout).not.toHaveBeenCalled();
 done(7);
 await expect(result).resolves.toBe(7);
 expect(DEFAULT_ASR_IDLE_MS).toBeGreaterThan(100000);
 expect(MAX_ASR_WINDOW_SAMPLES).toBe(480000);
});
it('enforces a foreground deadline even when inference keeps sending heartbeats',async()=>{
 vi.useFakeTimers();
 let beat=()=>{};
 const stop=vi.fn();
 const work=withActivityWatchdog(heartbeat=>{beat=heartbeat;return new Promise(()=>{})},{
  timeoutMs:1000,foregroundLimitMs:60,pollMs:5,visibility:null,onTimeout:stop
 });
 const timedOut=expect(work).rejects.toBeInstanceOf(WorkerStalledError);
 for(let i=0;i<5;i++){await vi.advanceTimersByTimeAsync(10);beat()}
 expect(stop).not.toHaveBeenCalled();
 await vi.advanceTimersByTimeAsync(10);await timedOut;
 expect(stop).toHaveBeenCalledOnce();
});
it('terminates stalled work exactly once and rejects with retryable Worker code',async()=>{
 vi.useFakeTimers();
 const timeout=vi.fn();
 const promise=withActivityWatchdog(()=>new Promise<void>(()=>{}),{timeoutMs:40,pollMs:10,visibility:null,onTimeout:timeout});
 const assertion=expect(promise).rejects.toMatchObject({code:'worker-failed'});
 await vi.advanceTimersByTimeAsync(45);
 await assertion;
 await vi.advanceTimersByTimeAsync(200);
 expect(timeout).toHaveBeenCalledTimes(1);
});
it('honours user cancellation immediately and does not call the timeout handler',async()=>{
 vi.useFakeTimers();
 const controller=new AbortController(),timeout=vi.fn();
 const result=withActivityWatchdog(()=>new Promise<void>(()=>{}),{timeoutMs:20,pollMs:5,visibility:null,signal:controller.signal,onTimeout:timeout});
 const assertion=expect(result).rejects.toThrow('Отменено');
 controller.abort();
 await assertion;
 await vi.advanceTimersByTimeAsync(100);
 expect(timeout).not.toHaveBeenCalled();
});

it('stops a stalled streaming decoder with a distinct error and preserves caller checkpoint ownership',async()=>{
 vi.useFakeTimers();
 const close=vi.fn();
 const read=vi.fn(()=>new Promise<Float32Array>(()=>{}));
 const result=withActivityWatchdog(()=>read(),{
  timeoutMs:60,pollMs:10,visibility:null,onTimeout:close,
  timeoutError:()=>new StreamDecodeStalledError()
 });
 const assertion=expect(result).rejects.toMatchObject({code:'stream-decode-stalled',name:'StreamDecodeStalledError'});
 await vi.advanceTimersByTimeAsync(75);
 await assertion;
 expect(close).toHaveBeenCalledOnce();
 expect(read).toHaveBeenCalledOnce();
 expect(DEFAULT_STREAM_DECODE_IDLE_MS).toBe(120000);
});


it('starts a new independent inactivity budget at the resample boundary',async()=>{
 vi.useFakeTimers();
 let heartbeat=()=>{},beginStage=(_ms:number)=>{void _ms};
 let stage:'decode'|'resample'='decode';
 const close=vi.fn();
 const result=withActivityWatchdog<void>((beat,begin)=>{heartbeat=beat;beginStage=begin;return new Promise(()=>{})},{
  timeoutMs:100,pollMs:5,visibility:null,onTimeout:close,timeoutError:()=>new StreamDecodeStalledError(stage)
 });
 const assertion=expect(result).rejects.toMatchObject({name:'StreamDecodeStalledError',stage:'resample'});
 for(let i=0;i<4;i++){await vi.advanceTimersByTimeAsync(80);heartbeat()}
 await vi.advanceTimersByTimeAsync(75);
 expect(close).not.toHaveBeenCalled();
 beginStage(40);stage='resample';
 await vi.advanceTimersByTimeAsync(35);expect(close).not.toHaveBeenCalled();
 await vi.advanceTimersByTimeAsync(10);await assertion;
 expect(close).toHaveBeenCalledOnce();
 expect(DEFAULT_STREAM_RESAMPLE_IDLE_MS).toBe(120000);
 expect(DEFAULT_STREAM_PCM_IDLE_MS).toBe(30000);
});
it('ignores late stage transitions, heartbeats and results after a PCM timeout',async()=>{
 vi.useFakeTimers();
 let beat=()=>{},begin=(_ms:number)=>{void _ms},done=(_v:number)=>{void _v};
 const close=vi.fn();
 const result=withActivityWatchdog<number>((h,b)=>{beat=h;begin=b;return new Promise(resolve=>{done=resolve})},{
  timeoutMs:30,pollMs:5,visibility:null,onTimeout:close,timeoutError:()=>new StreamDecodeStalledError('pcm-check')
 });
 const assertion=expect(result).rejects.toMatchObject({stage:'pcm-check'});
 await vi.advanceTimersByTimeAsync(35);await assertion;
 beat();begin(500);done(42);await vi.advanceTimersByTimeAsync(500);
 expect(close).toHaveBeenCalledOnce();
});

it('PIPE-05 rejects unconfirmed disposal instead of allowing an automatic retry',async()=>{
 vi.useFakeTimers();
 const close=vi.fn(()=>{throw new Error('native disposal failed')});
 const result=withActivityWatchdog(()=>new Promise<void>(()=>{}),{timeoutMs:30,pollMs:5,visibility:null,onTimeout:close});
 const assertion=expect(result).rejects.toMatchObject({code:'worker-disposal-failed',name:'WorkerDisposalError'});
 await vi.advanceTimersByTimeAsync(35);await assertion;expect(close).toHaveBeenCalledOnce();
});

it('enforces a wall deadline in a hidden tab despite decoder heartbeats',async()=>{
 vi.useFakeTimers();
 let beat=()=>{};
 const stop=vi.fn();
 const visibility={visibilityState:'hidden',addEventListener:vi.fn(),removeEventListener:vi.fn()} as const;
 const result=withActivityWatchdog<void>(heartbeat=>{beat=heartbeat;return new Promise(()=>{})},{
  timeoutMs:500,foregroundLimitMs:60,wallLimitMs:70,pollMs:5,visibility,onTimeout:stop
 });
 const rejected=expect(result).rejects.toBeInstanceOf(WorkerStalledError);
 await vi.advanceTimersByTimeAsync(65);beat();expect(stop).not.toHaveBeenCalled();
 await vi.advanceTimersByTimeAsync(5);await rejected;
 expect(stop).toHaveBeenCalledOnce();
});
