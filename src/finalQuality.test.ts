import {expect,it} from 'vitest';
import {inspectFinal,sameFinalOutput,finalQualitySummary,safeExportVariant,unverifiedReadback,type FinalInput} from './finalQuality';
const segments=[{start:0,end:3,text:'Первый, второй! '},{start:26,end:27,text:'Третий'}];
const base:FinalInput={asrComplete:true,nextWindow:3,segments,params:{diarize:false},asrQuality:{examinedWindows:3,warningWindows:0}};
const check=(x:FinalInput)=>inspectFinal(x,960000,3,false);
it('PIPE-13 confirms complete structural output and selects plain export',()=>{
 const q=check(base);expect(q).toMatchObject({status:'verified',committedWindows:3,textSegments:2});expect(safeExportVariant(q)).toBe('plain');
});
it('PIPE-13 blocks incomplete and volatile output',()=>{
 for(const x of [{...base,nextWindow:2},{...base,asrComplete:false},{...base,volatileSegments:segments}]){
  const q=check(x);expect(q.status).toBe('blocked');expect(safeExportVariant(q)).toBeNull();
 }
});
it('PIPE-13 treats silence as a warning without requesting an empty file',()=>{
 const q=check({...base,segments:[]});expect(q.status).toBe('warnings');expect(q.issues).toContain('empty-text');expect(safeExportVariant(q)).toBeNull();
});
it('PIPE-13 retains existing timestamp tolerance and reports duplicate/order warnings',()=>{
 expect(check({...base,segments:[{start:0,end:61.01,text:'x'}]}).status).toBe('blocked');
 const q=check({...base,segments:[{start:60,end:60.5,text:'x'},{start:1,end:2,text:'y'},{start:1,end:2,text:'y'}],asrQuality:{examinedWindows:2,warningWindows:1}});
 expect(q.status).toBe('warnings');expect(q.issues).toEqual(expect.arrayContaining(['timestamp-overrun','timestamp-order','adjacent-duplicate','asr-warnings','asr-evidence-incomplete']));
});
it('PIPE-13 validates legacy speaker rows and reports unknown or unavailable speakers',()=>{
 const x={...base,params:{diarize:true},speakerSegments:[{...segments[0],speaker:'A'},{...segments[1],speaker:'SPEAKER_UNKNOWN'}]};
 const q=check(x);expect(q).toMatchObject({speakerState:'partial',unknownSpeakerSegments:1});expect(safeExportVariant(q)).toBe('speakers');
 expect(check({...x,speakerSegments:[{...segments[0],text:'altered'}]}).status).toBe('blocked');
 expect(check({...x,speakerSegments:undefined}).speakerState).toBe('missing');expect(inspectFinal(x,960000,3,true).speakerState).toBe('unavailable');
});
it('PIPE-13 requires exact character partition and in-source word-speaker timing',()=>{
 const x={...base,params:{diarize:true},wordSpeakerStats:{outputSegments:3},speakerSegments:[{start:.2,end:1,text:'Первый, ',speaker:'A'},{start:1.2,end:2,text:'второй! ',speaker:'B'},{...segments[1],speaker:'A'}]};
 expect(check(x).status).toBe('verified');
 for(const rows of [[{...x.speakerSegments[0],text:'Первый,'},...x.speakerSegments.slice(1)],[{...x.speakerSegments[0],end:4},...x.speakerSegments.slice(1)],x.speakerSegments.slice(0,2)])
  expect(check({...x,speakerSegments:rows}).status).toBe('blocked');
});
it('PIPE-13 checks exact readback and downgrades unconfirmed output',()=>{
 expect(sameFinalOutput(base,structuredClone(base))).toBe(true);
 expect(sameFinalOutput(base,{...base,segments:[{...segments[0],text:'changed'},segments[1]]})).toBe(false);
 expect(sameFinalOutput(base,{...base,asrQuality:{examinedWindows:3,warningWindows:1}})).toBe(false);
 const q=unverifiedReadback(check(base));expect(q.status).toBe('blocked');expect(q.issues).toContain('readback-unverified');expect(safeExportVariant(q)).toBeNull();
});
it('PIPE-13 projects only closed diagnostic fields',()=>{
 const q=check(base);expect(finalQualitySummary({...q,private:'SECRET'})).toEqual(q);
 expect(finalQualitySummary({...q,issues:['SECRET']})).toBeNull();
 expect(finalQualitySummary({...q,status:'warnings'})).toBeNull();
 expect(finalQualitySummary({...q,textSegments:99})).toBeNull();
});
