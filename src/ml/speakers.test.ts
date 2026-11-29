import {expect,it} from 'vitest';
import {mapSpeakers,diagnoseSpeakerTurns,alignSpeakers} from './speakers';
it('aggregates fragmented real overlap per voice instead of choosing one longest turn',()=>{
 expect(mapSpeakers([{start:0,end:10,text:'Реплика'}],[{start:0,end:3,speaker:'A'},{start:3,end:7,speaker:'B'},{start:7,end:10,speaker:'A'}])[0].speaker).toBe('A');
});
it('handles point segments, boundaries, silence and ambiguous ties without invented labels',()=>{
 const turns=[{start:1,end:2,speaker:'A'},{start:2,end:3,speaker:'B'}];
 const result=mapSpeakers([{start:1.5,end:1.5,text:'a'},{start:2,end:2,text:'b'},{start:4,end:5,text:'gap'},{start:1,end:3,text:'tie'}],turns);
 expect(result.map(s=>s.speaker)).toEqual(['A','B',undefined,undefined]);
});

it('classifies invalid raw speaker turns without exposing labels or changing alignment',()=>{
 const turns=[{start:0,end:1,speaker:'private-label'},{start:1,end:2,speaker:'UNKNOWN'},{start:1,end:2,speaker:4},{start:2,end:1,speaker:'B'},{start:20,end:21,speaker:'C'},{start:1,end:2,speakerId:2},{start:'1',end:2,speaker:'D'}];
 const result=diagnoseSpeakerTurns(turns,10);
 expect(result).toMatchObject({total:7,valid:1,unknownSpeaker:1,numericSpeaker:1,reversedTime:1,outsideDuration:1,missingSpeaker:1,nonNumericTime:1,alternateSpeakerField:1});
 expect(JSON.stringify(result)).not.toContain('private-label');
 const canonical=turns.filter((t):t is {start:number;end:number;speaker:string}=>typeof t.start==='number'&&typeof t.speaker==='string');
 expect(alignSpeakers([],canonical,undefined,10).stats.validTurns).toBe(1);
});
