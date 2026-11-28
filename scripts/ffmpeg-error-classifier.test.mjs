import {readFileSync} from 'node:fs';
import {createContext,runInContext} from 'node:vm';
import {expect,it} from 'vitest';
const source=readFileSync(new URL('../src/ffmpegErrorClassifier.js',import.meta.url),'utf8');
it('classifies fixed FFmpeg failure categories without exporting raw lines',()=>{
 const collector=runInContext(source+'\nglobalThis.createFfmpegErrorCollector()',createContext({}));
 for(const message of ['[mp3] Header missing','Decoder (codec mp3) not found','Invalid data found when processing input','Protocol https not on whitelist','Cannot allocate memory','Output file does not contain any stream','Unrecognized option x','Error reading /source/input','PRIVATE SECRET'])collector.observe({type:'stderr',message});
 collector.observe({type:'stdout',message:'ignore'});
 const result=collector.snapshot();
 expect(result.errorLines).toBe(9);
 expect(result.details).toEqual(['command-option','damaged-frame','input-protocol','invalid-container','io','memory','missing-audio','other','unsupported-codec']);
 expect(JSON.stringify(result)).not.toContain('PRIVATE');
 expect(JSON.stringify(result)).not.toContain('/source/input');
});
it('bounds counts and ignores empty/non-stderr messages',()=>{
 const collector=runInContext(source+'\nglobalThis.createFfmpegErrorCollector()',createContext({}));
 collector.observe({type:'stderr',message:''});
 for(let i=0;i<10002;i++)collector.observe({type:'stderr',message:'Unknown error'});
 expect(collector.snapshot()).toEqual({details:['other'],errorLines:10000});
});

it('DEC-FRAME recognizes only documented MPEG syntax messages and keeps unknown errors distinct',()=>{
 const collector=runInContext(source+'\nglobalThis.createFfmpegErrorCollector()',createContext({}));
 for(const message of [
  '[mp3float @ 0x1234] invalid new backstep -1',
  '[mp3 @ 0x2] invalid old backstep 513',
  '[mp3float @ 0x3] invalid block type',
  '[mp3float @ 0x4] incomplete frame',
  '[mp3float @ 0x5] Packet is too small'
 ])collector.observe({type:'stderr',message});
 expect(collector.snapshot()).toEqual({details:['damaged-frame'],errorLines:5});
 for(const message of ['[aac @ 0x1] invalid block type','[mp3float @ 0x1] invalid new backstep -1 UNKNOWN','Last message repeated 5 times'])
  collector.observe({type:'stderr',message});
 expect(collector.snapshot()).toEqual({details:['damaged-frame','other'],errorLines:8});
});
it('DEC-FRAME prioritizes memory and I/O over generic decode errors',()=>{
 const collector=runInContext(source+'\nglobalThis.createFfmpegErrorCollector()',createContext({}));
 for(const message of ['Error while decoding stream #0:0: Input/output error','Error while decoding stream #0:0: Cannot allocate memory'])
  collector.observe({type:'stderr',message});
 expect(collector.snapshot()).toEqual({details:['io','memory'],errorLines:2});
});

it('DEC-FRAME separates the exact single terminal WASM exit marker only after exit 0',()=>{
 const collector=runInContext(source+'\nglobalThis.createFfmpegErrorCollector()',createContext({}));
 for(const message of ['[mp3float @ 0x1234] big_values too big','Error while decoding MPEG audio frame.','Error while decoding stream #0:0: Invalid data found when processing input','Aborted()'])
  collector.observe({type:'stderr',message});
 expect(collector.snapshot()).toEqual({details:['damaged-frame','other'],errorLines:4});
 expect(collector.snapshot(1)).toEqual({details:['damaged-frame','other'],errorLines:4});
 expect(collector.snapshot(-1)).toEqual({details:['damaged-frame','other'],errorLines:4});
 expect(collector.snapshot(0)).toEqual({details:['damaged-frame'],errorLines:3});
});
it('DEC-FRAME preserves real aborts, other errors, duplicate and nonterminal markers',()=>{
 const classify=messages=>{
  const collector=runInContext(source+'\nglobalThis.createFfmpegErrorCollector()',createContext({}));
  for(const message of messages)collector.observe({type:'stderr',message});
  return collector.snapshot(0);
 };
 for(const messages of [['Aborted(OOM)'],['Aborted(assertion failed)'],['Aborted'],['Aborted()','Aborted()'],['Aborted()','Header missing'],['Unknown error','Aborted()']])
  expect(classify(messages).details).toContain('other');
 expect(classify(['Cannot allocate memory','Aborted()'])).toEqual({details:['memory'],errorLines:1});
 expect(classify(['Aborted()'])).toEqual({details:[],errorLines:0});
 expect(classify(['Unknown error','Aborted()']).errorLines).toBe(1);
 expect(classify([...Array(9999).fill('Header missing'),'Aborted()']).errorLines).toBe(10000);
});
