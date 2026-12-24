import {recordingDatePrefix,validRecordingDate} from './audioMetadata';
import type {TranscriptSegment} from '@yourdevice/engine';
export interface FormatOptions{timestamps:boolean;diarize:boolean;groupWords?:boolean}
export function formatTime(seconds:number):string{
 if(!Number.isFinite(seconds)||seconds<0)throw new Error('Некорректная временная метка.');
 const value=Math.floor(seconds),h=Math.floor(value/3600),m=Math.floor(value%3600/60),s=value%60;
 const pad=(n:number)=>String(n).padStart(2,'0');
 return h?`${pad(h)}:${pad(m)}:${pad(s)}`:`${pad(m)}:${pad(s)}`;
}
// GigaAM emits word timings. Keep those intact and assemble phrases only for TXT.
function phrases(rows:readonly TranscriptSegment[],diarize:boolean,ignoreTimes=false){
 const result:TranscriptSegment[]=[];
 for(const row of rows){
  if(!ignoreTimes&&(!Number.isFinite(row.start)||row.start<0||!Number.isFinite(row.end)||row.end<row.start))
   throw new Error('Некорректные границы сегмента. Экспорт остановлен.');
  const text=row.text.replace(/\s+/g,' ').trim();
  if(!text)continue;
  const last=result.at(-1);
  const punctuation=/^[,.;:!?…%)»]/u.test(text);
  if(!last||text.startsWith('[Пропуск ')||last.text.startsWith('[Пропуск ')||
     (diarize&&last.speaker?.trim()!==row.speaker?.trim())||
     (!punctuation&&(
      (!ignoreTimes&&row.start-last.end>=1.5)||
      /[.!?…][»”"')\]]*$/u.test(last.text)||
      (last.text.length>=100&&/[,;:]$/u.test(last.text))||
      last.text.length+1+text.length>180
     ))){
   result.push({...row,text});
  }else{
   last.text+=(punctuation||/[«(]$/u.test(last.text)?'':' ')+text;
   last.end=Math.max(last.end,row.end);
  }
 }
 return result;
}
export function formatTranscript(segments:readonly TranscriptSegment[],options:FormatOptions):string{
 const speakers=new Map<string,string>();
 const sorted=[...segments].sort((a,b)=>a.start-b.start);
 const lines=(options.groupWords?phrases(sorted,options.diarize):sorted).map(segment=>{
  if(!Number.isFinite(segment.start)||segment.start<0||!Number.isFinite(segment.end)||segment.end<segment.start)throw new Error('Некорректные границы сегмента. Экспорт остановлен.');
  const text=segment.text.replace(/\s+/g,' ').trim();if(!text)return '';
  const prefix:string[]=[];
  if(options.timestamps)prefix.push(`[${formatTime(segment.start)}]`);
  if(options.diarize){
   const original=segment.speaker?.trim();let id='SPEAKER_UNKNOWN';
   if(original&&!/^(speaker[_ ]?)?unknown$/i.test(original)){
    let known=speakers.get(original);if(!known){known='SPEAKER_'+String(speakers.size).padStart(2,'0');speakers.set(original,known)}id=known;
   }
   prefix.push(`[${id}]:`);
  }
  return [...prefix,text].join(' ');
 }).filter(Boolean);
 return lines.length?lines.join('\r\n')+'\r\n':'';
}
// Recovery export: preserve source order if timestamp validation failed.
// Refuse malformed text instead of silently omitting rows.
export function formatRecoveryText(segments:readonly TranscriptSegment[],groupWords=false):string{
 if(!Array.isArray(segments)||segments.some(s=>!s||typeof s.text!=='string'))throw new Error('Некорректный текст. Экспорт остановлен.');
 const lines=(groupWords?phrases(segments,false,true):segments).map(s=>s.text.replace(/\s+/g,' ').trim()).filter(Boolean);
 return lines.length?lines.join('\r\n')+'\r\n':'';
}
export function transcriptBlob(text:string):Blob{return new Blob(['\ufeff',text],{type:'text/plain;charset=utf-8'})}
export function transcriptFilename(source:string,date:string,partial=false):string{
 const stem=source.replace(/\.[^.]+$/,'').trim();
 const prefix=recordingDatePrefix.exec(stem)?.[1];
 const title=prefix&&validRecordingDate(prefix)?stem.slice(prefix.length).trim():stem;
 const label=title.replace(/^Запись\s+совещания\s+(?=\d)/iu,'Запись ');
 const name=/^Запись(?:\s|$)/iu.test(label)?label:'Запись '+label;
 const base=name.replace(/[<>:"/\\|?*]/g,'_').split('').map(char=>char.charCodeAt(0)<32?'_':char)
  .join('').slice(0,148).replace(/[. ]+$/,'');
 return date+' '+base+(partial?'_partial':'')+'.txt';
}
export function downloadTranscript(text:string,filename:string):void{
 if(!text.trim())throw new Error('Текст для скачивания отсутствует.');
 const url=URL.createObjectURL(transcriptBlob(text));const link=document.createElement('a');
 try{link.href=url;link.download=filename;document.body.appendChild(link);link.click()}
 finally{link.remove();setTimeout(()=>URL.revokeObjectURL(url),30000)}
}
