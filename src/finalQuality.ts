// PIPE-13: final structural QA; no inference or automatic text correction.
export type FinalRow={start:number;end:number;text:string;speaker?:string};
export type FinalInput={asrComplete:boolean;nextWindow:number;segments:readonly FinalRow[];speakerSegments?:readonly FinalRow[];volatileSegments?:readonly FinalRow[];wordSpeakerStats?:{outputSegments:number};asrQuality?:{examinedWindows:number;warningWindows:number};params:{diarize:boolean}};
export type FinalIssue='incomplete-windows'|'invalid-asr-rows'|'volatile-text'|'readback-unverified'|'invalid-speaker-rows'|'speaker-text-mismatch'|'empty-text'|'timestamp-overrun'|'timestamp-order'|'adjacent-duplicate'|'asr-warnings'|'asr-evidence-incomplete'|'speakers-missing'|'speakers-unknown'|'speakers-streaming-unavailable';
const HARD:readonly FinalIssue[]=['incomplete-windows','invalid-asr-rows','volatile-text','readback-unverified','invalid-speaker-rows','speaker-text-mismatch'];
const ISSUES:readonly FinalIssue[]=[...HARD,'empty-text','timestamp-overrun','timestamp-order','adjacent-duplicate','asr-warnings','asr-evidence-incomplete','speakers-missing','speakers-unknown','speakers-streaming-unavailable'];
export type FinalQualityReport={revision:1;status:'verified'|'warnings'|'blocked';samples:number;expectedWindows:number;committedWindows:number;sourceSegments:number;textSegments:number;outputSpeakerSegments:number;unknownSpeakerSegments:number;asrExaminedWindows:number;asrWarningWindows:number;speakerState:'disabled'|'unavailable'|'missing'|'partial'|'complete';issues:FinalIssue[]};
export class FinalQualityError extends Error{
 readonly code='final-quality-invalid';
 constructor(){super('Итоговая проверка не пройдена. Сохранённые результаты доступны для проверки.');this.name='FinalQualityError'}
}
const integer=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0;
function validRows(rows:readonly FinalRow[],duration:number){
 return Array.isArray(rows)&&rows.every(s=>s&&typeof s.text==='string'&&Number.isFinite(s.start)&&Number.isFinite(s.end)&&s.start>=0&&s.end>=s.start&&s.end<=duration+1+1e-6&&(s.speaker===undefined||typeof s.speaker==='string'));
}
function knownSpeaker(s:FinalRow){const v=s.speaker?.trim();return Boolean(v&&!/^(speaker[_ ]?)?unknown$/i.test(v))}
function preservesText(source:readonly FinalRow[],rows:readonly FinalRow[],wordMode:boolean):boolean{
 if(!wordMode)return source.length===rows.length&&source.every((s,i)=>s.text===rows[i].text&&s.start===rows[i].start&&s.end===rows[i].end);
 // A split may change times within the source interval, never reorder or omit
 // its characters. Compare one source row at a time without concatenating all text.
 let pos=0;
 for(const s of source){
  let offset=0;
  do{
   const r=rows[pos++];if(!r||!s.text.startsWith(r.text,offset)||r.start<s.start-1e-6||r.end>s.end+1e-6)return false;
   if(!r.text.length&&s.text.length)return false;
   offset+=r.text.length;
  }while(offset<s.text.length);
  if(offset!==s.text.length)return false;
 }
 return pos===rows.length;
}
export function inspectFinal(input:FinalInput,samples:number,expectedWindows:number,streamed:boolean):FinalQualityReport{
 if(!integer(samples)||!samples||!integer(expectedWindows)||!expectedWindows)throw new FinalQualityError();
 const issues=new Set<FinalIssue>(),duration=samples/16000;
 if(!input.asrComplete||input.nextWindow!==expectedWindows)issues.add('incomplete-windows');
 if(input.volatileSegments!==undefined)issues.add('volatile-text');
 const valid=validRows(input.segments,duration),rows=Array.isArray(input.segments)?input.segments:[];
 if(!valid)issues.add('invalid-asr-rows');
 let textSegments=0,previous:FinalRow|undefined;
 if(valid)for(const s of rows){
  if(s.text.trim())textSegments++;
  if(s.end>duration+1e-6)issues.add('timestamp-overrun');
  if(previous&&s.start<previous.start)issues.add('timestamp-order');
  if(previous&&s.text.trim()&&s.text===previous.text&&s.start===previous.start&&s.end===previous.end)issues.add('adjacent-duplicate');
  previous=s;
 }
 if(valid&&!textSegments)issues.add('empty-text');
 const q=input.asrQuality,examined=q&&integer(q.examinedWindows)&&q.examinedWindows<=input.nextWindow?q.examinedWindows:0;
 const warnings=q&&integer(q.warningWindows)&&q.warningWindows<=examined?q.warningWindows:0;
 if(examined!==expectedWindows)issues.add('asr-evidence-incomplete');
 if(warnings)issues.add('asr-warnings');
 const speakerRows=input.speakerSegments;let speakerState:FinalQualityReport['speakerState']='disabled',unknown=0;
 if(input.params.diarize){
  if(streamed){speakerState='unavailable';issues.add('speakers-streaming-unavailable')}
  else if(!speakerRows){speakerState='missing';issues.add('speakers-missing')}
  else if(!validRows(speakerRows,duration)){speakerState='partial';issues.add('invalid-speaker-rows')}
  else{
   if(valid&&(!preservesText(rows,speakerRows,input.wordSpeakerStats!==undefined)||(input.wordSpeakerStats&&input.wordSpeakerStats.outputSegments!==speakerRows.length)))issues.add('speaker-text-mismatch');
   for(const s of speakerRows)if(s.text.trim()&&!knownSpeaker(s))unknown++;
   speakerState=unknown?'partial':'complete';if(unknown)issues.add('speakers-unknown');
  }
 }
 return {revision:1,status:[...issues].some(x=>HARD.includes(x))?'blocked':issues.size?'warnings':'verified',samples,expectedWindows,committedWindows:integer(input.nextWindow)?input.nextWindow:0,sourceSegments:rows.length,textSegments,outputSpeakerSegments:Array.isArray(speakerRows)?speakerRows.length:0,unknownSpeakerSegments:unknown,asrExaminedWindows:examined,asrWarningWindows:warnings,speakerState,issues:ISSUES.filter(x=>issues.has(x))};
}
export function finalQualitySummary(value:unknown):FinalQualityReport|null{
 if(!value||typeof value!=='object')return null;
 const r=value as FinalQualityReport;
 if(r.revision!==1||!['verified','warnings','blocked'].includes(r.status)||!['disabled','unavailable','missing','partial','complete'].includes(r.speakerState)||
  ![r.samples,r.expectedWindows,r.committedWindows,r.sourceSegments,r.textSegments,r.outputSpeakerSegments,r.unknownSpeakerSegments,r.asrExaminedWindows,r.asrWarningWindows].every(integer)||
  !r.samples||!r.expectedWindows||r.textSegments>r.sourceSegments||r.unknownSpeakerSegments>r.outputSpeakerSegments||r.asrWarningWindows>r.asrExaminedWindows||r.asrExaminedWindows>r.committedWindows||
  !Array.isArray(r.issues)||r.issues.length>ISSUES.length||r.issues.some(x=>!ISSUES.includes(x))||new Set(r.issues).size!==r.issues.length||
  r.status!==(r.issues.some(x=>HARD.includes(x))?'blocked':r.issues.length?'warnings':'verified'))return null;
 return {revision:1,status:r.status,samples:r.samples,expectedWindows:r.expectedWindows,committedWindows:r.committedWindows,sourceSegments:r.sourceSegments,textSegments:r.textSegments,outputSpeakerSegments:r.outputSpeakerSegments,unknownSpeakerSegments:r.unknownSpeakerSegments,asrExaminedWindows:r.asrExaminedWindows,asrWarningWindows:r.asrWarningWindows,speakerState:r.speakerState,issues:[...r.issues]};
}
function sameRows(a:readonly FinalRow[]|undefined,b:readonly FinalRow[]|undefined){
 return a===undefined||b===undefined?a===b:a.length===b.length&&a.every((s,i)=>s.start===b[i].start&&s.end===b[i].end&&s.text===b[i].text&&s.speaker===b[i].speaker);
}
export function sameFinalOutput(a:FinalInput,b:FinalInput):boolean{
 return a.asrComplete===b.asrComplete&&a.nextWindow===b.nextWindow&&a.params.diarize===b.params.diarize&&sameRows(a.segments,b.segments)&&sameRows(a.speakerSegments,b.speakerSegments)&&JSON.stringify(a.wordSpeakerStats)===JSON.stringify(b.wordSpeakerStats)&&JSON.stringify(a.asrQuality)===JSON.stringify(b.asrQuality);
}
export function unverifiedReadback(report:FinalQualityReport):FinalQualityReport{
 return {...report,status:'blocked',issues:ISSUES.filter(x=>x==='readback-unverified'||report.issues.includes(x))};
}
export function safeExportVariant(r:FinalQualityReport):'plain'|'speakers'|null{
 if(r.status==='blocked'||!r.textSegments)return null;
 return r.speakerState==='complete'||r.speakerState==='partial'?'speakers':'plain';
}
