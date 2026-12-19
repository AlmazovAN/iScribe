import {ADTS,CustomSource,FLAC,Input,MP3,MP4,OGG,QTFF,WAVE,WEBM} from 'mediabunny';

// Metadata only: no PCM decode and no additional ML session.
export function audioDuration(file:File):Promise<number|undefined>{
 return new Promise(resolve=>{
  const audio=document.createElement('audio'),url=URL.createObjectURL(file);
  let settled=false;
  const finish=(duration?:number)=>{if(settled)return;settled=true;clearTimeout(timer);audio.removeAttribute('src');audio.load();URL.revokeObjectURL(url);resolve(duration)};
  const timer=setTimeout(()=>finish(),10000);
  audio.preload='metadata';audio.onloadedmetadata=()=>finish(Number.isFinite(audio.duration)&&audio.duration>0?audio.duration:undefined);audio.onerror=()=>finish();audio.src=url;
 });
}

const formats=[MP3,WAVE,MP4,QTFF,OGG,WEBM,ADTS,FLAC];
export const recordingDatePrefix=/^(\d{4}-\d{2}-\d{2})(?=\s|$)/;
export function validRecordingDate(value:string):boolean{
 const date=new Date(value+'T00:00:00Z');
 return /^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===value;
}
function dateLabel(date:Date,local=false):string|undefined{
 if(!Number.isFinite(date.getTime()))return;
 if(!local)return date.toISOString().slice(0,10);
 return [String(date.getFullYear()).padStart(4,'0'),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');
}
export async function recordingDate(name:string,file:File|undefined,fallbackMs:number):Promise<string>{
 const candidates=[recordingDatePrefix.exec(name)?.[1]];
 if(file){
  if(file.lastModified>0)candidates.push(dateLabel(new Date(file.lastModified),true));
  // Bound optional metadata reads, including files with large embedded artwork.
  let remainingBytes=8*1024*1024;
  const blob=file.slice();
  const source=new CustomSource({
   getSize:()=>blob.size,
   async read(start,end){
    const count=end-start;
    if(count>remainingBytes)throw new Error('Audio metadata read limit');
    remainingBytes-=count;
    const bytes=new Uint8Array(await blob.slice(start,end).arrayBuffer());
    if(bytes.length!==count)throw new Error('Incomplete audio metadata read');
    return bytes;
   },
   handleUnhandledError:()=>{}
  });
  const input=new Input({source,formats});
  let clearDeadline=()=>{};
  try{
   const deadline=new Promise<undefined>(resolve=>{
    const timer=setTimeout(resolve,1500);
    clearDeadline=()=>clearTimeout(timer);
   });
   const tags=await Promise.race([input.getMetadataTags(),deadline]);
   if(tags?.date)candidates.push(dateLabel(tags.date));
   if(tags?.creationTime)candidates.push(dateLabel(tags.creationTime));
  }catch{/* An unreadable tag never blocks transcription or export. */}
  finally{clearDeadline();input.dispose()}
 }
 return candidates.filter((date):date is string=>Boolean(date&&validRecordingDate(date))).sort()[0]
  ??dateLabel(new Date(fallbackMs),true)??new Date().toISOString().slice(0,10);
}
