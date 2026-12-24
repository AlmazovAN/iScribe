import {expect,it} from 'vitest';
import {formatTime,formatTranscript,formatRecoveryText,transcriptBlob,transcriptFilename} from './formatTranscript';
const segments=[{start:309,end:310,text:'Продолжение следует...',speaker:'B'},{start:5,end:6,text:'Угу.',speaker:'B'},{start:606,end:608,text:'Саша, я сейчас вернусь.',speaker:'A'},{start:609,end:610,text:'Угу.',speaker:'B'}];
it('matches the contract and numbers speakers by first appearance without mutating input',()=>{
 expect(formatTranscript(segments,{timestamps:true,diarize:true})).toBe('[00:05] [SPEAKER_00]: Угу.\r\n[05:09] [SPEAKER_00]: Продолжение следует...\r\n[10:06] [SPEAKER_01]: Саша, я сейчас вернусь.\r\n[10:09] [SPEAKER_00]: Угу.\r\n');expect(segments[0].start).toBe(309);
});
it('uses HH:MM:SS from one hour and floors fractional seconds',()=>{expect(formatTime(3599.9)).toBe('59:59');expect(formatTime(3600)).toBe('01:00:00');expect(formatTime(3661)).toBe('01:01:01')});
it('does not invent speaker IDs and respects both switches',()=>{
 const data=[{start:0,end:1,text:' Да. \n Хорошо. '}];
 expect(formatTranscript(data,{timestamps:true,diarize:true})).toBe('[00:00] [SPEAKER_UNKNOWN]: Да. Хорошо.\r\n');
 expect(formatTranscript(data,{timestamps:false,diarize:false})).toBe('Да. Хорошо.\r\n');
 expect(formatTranscript(data,{timestamps:false,diarize:true})).toBe('[SPEAKER_UNKNOWN]: Да. Хорошо.\r\n');
 expect(formatTranscript(data,{timestamps:true,diarize:false})).toBe('[00:00] Да. Хорошо.\r\n');
});
it('rejects invalid timestamps and bounds',()=>{expect(()=>formatTime(-1)).toThrow();expect(()=>formatTime(Infinity)).toThrow();expect(()=>formatTranscript([{start:2,end:1,text:'x'}],{timestamps:true,diarize:true})).toThrow()});
it('exports UTF-8 BOM and Cyrillic without loss and a Windows-safe filename',async()=>{
 const blob=transcriptBlob('Привет\r\n');const bytes=new Uint8Array(await blob.arrayBuffer());expect([...bytes.slice(0,3)]).toEqual([239,187,191]);expect(new TextDecoder().decode(bytes)).toBe('Привет\r\n');expect(transcriptFilename('Запись совещания 85 Дым КорниКолос ДКН стат.mp3','2026-12-18')).toBe('2026-12-18 Запись 85 Дым КорниКолос ДКН стат.txt');
});

it('PIPE-13 provides plain recovery text in source order without invalid timestamps',()=>{
 const rows=[{start:NaN,end:1,text:'Первый'},{start:0,end:-1,text:'Второй'}];
 expect(formatRecoveryText(rows)).toBe('Первый\r\nВторой\r\n');
 expect(()=>formatTranscript(rows,{timestamps:true,diarize:false})).toThrow();
});

it('avoids duplicating a date prefix and flags incomplete exports',()=>{
 expect(transcriptFilename('2026-11-09 Запись 2 Мень Гор регул АКБ Рад.m4a','2026-11-09')).toBe('2026-11-09 Запись 2 Мень Гор регул АКБ Рад.txt');
 expect(transcriptFilename('Запись 2.wav','2026-11-09',true)).toBe('2026-11-09 Запись 2_partial.txt');
});

it('joins timed words across seconds while preserving pauses, speakers and source timings',()=>{
 const rows=[
  {start:0,end:.3,text:'Доброе',speaker:'А'},
  {start:.4,end:.8,text:'утро,',speaker:'А'},
  {start:1.2,end:1.5,text:'коллеги!',speaker:'А'},
  {start:1.7,end:2,text:'Начнём',speaker:'А'},
  {start:2.2,end:2.5,text:'сейчас',speaker:'Б'},
  {start:4.5,end:5,text:'или',speaker:'Б'},
  {start:5,end:5.2,text:'позже?',speaker:'Б'}
 ];
 const original=structuredClone(rows);
 const opts={timestamps:true,diarize:false,groupWords:true};
 expect(formatTranscript(rows,opts)).toBe('[00:00] Доброе утро, коллеги!\r\n[00:01] Начнём сейчас\r\n[00:04] или позже?\r\n');
 expect(formatTranscript(rows,{...opts,diarize:true})).toContain('[00:01] [SPEAKER_00]: Начнём\r\n[00:02] [SPEAKER_01]: сейчас');
 expect(formatTranscript(rows,{...opts,timestamps:false})).toContain('Доброе утро, коллеги!\r\nНачнём сейчас');
 expect(rows).toEqual(original);
 expect(()=>formatTranscript([...rows,{start:5,end:4,text:'x'}],opts)).toThrow();
});
it('keeps gap markers separate and bounds unpunctuated word runs',()=>{
 const rows=Array.from({length:80},(_,i)=>({start:i/4,end:(i+1)/4,text:'слово'}));
 rows[2].text='[Пропуск 00:01 – 00:02]';
 const text=formatTranscript(rows,{timestamps:false,diarize:false,groupWords:true});
 expect(text).toContain('\r\n[Пропуск 00:01 – 00:02]\r\n');
 expect(text.trim().split('\r\n').every(line=>line.length<=180)).toBe(true);
 expect(text.trim().split(/\s+/).join(' ')).toBe(rows.map(r=>r.text).join(' '));
});
