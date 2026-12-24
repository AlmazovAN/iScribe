import {MAX_FILE_BYTES,validateFile} from './audio';

export function parseDriveLink(value:string){
 const invalid=new Error('Вставьте ссылку на отдельный файл Google Диска.');
 let url:URL;
 try{url=new URL(value.trim())}catch{throw invalid}
 if(url.origin!=='https://drive.google.com'||url.username||url.password)throw invalid;
 const id=url.pathname.match(/^\/file\/(?:u\/\d+\/)?d\/([\w-]+)(?:\/|$)/)?.[1]??
  (/^\/(open|uc)$/.test(url.pathname)?url.searchParams.get('id'):null);
 const resource=url.searchParams.get('resourcekey');
 if(!id||!/^[-\w]+$/.test(id)||resource&&!/^[-\w]+$/.test(resource))throw invalid;
 return {id,resource};
}

export async function downloadDrive(link:string,key:string,signal:AbortSignal,progress:(name:string,bytes:number,size:number)=>void){
 const {id,resource}=parseDriveLink(link);
 if(!key.trim())throw new Error('Для загрузки нужен ключ Google Drive API.');
 const headers=new Headers({'X-Goog-Api-Key':key.trim()});
 if(resource)headers.set('X-Goog-Drive-Resource-Keys',id+'/'+resource);
 async function request(query:string){
  const response=await fetch('https://www.googleapis.com/drive/v3/files/'+id+'?supportsAllDrives=true&'+query,
   {signal,headers,credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',redirect:'error'});
  if(!response.ok){
   if(response.status===404)throw new Error('Файл недоступен. Проверьте доступ по ссылке.');
   if(response.status===429)throw new Error('Google временно ограничил загрузку. Повторите позже.');
   throw new Error('Google Диск отклонил запрос. Проверьте ключ API и доступ к файлу.');
  }
  return response;
 }
 const meta=await (await request('fields=name,size,mimeType,modifiedTime')).json();
 if(typeof meta.name!=='string'||!meta.size||meta.mimeType?.startsWith('application/vnd.google-apps.'))
  throw new Error('Выберите отдельный аудио- или видеофайл.');
 const size=Number(meta.size),name=meta.name,type=String(meta.mimeType??'');
 validateFile({name,size,type});
 const space=await navigator.storage?.estimate?.().catch(()=>undefined);
 if(space?.quota&&space.usage!==undefined&&size>space.quota-space.usage)throw new Error('Недостаточно места в хранилище браузера.');
 progress(name,0,size);
 const response=await request('alt=media');
 if(!response.body||response.headers.get('content-type')?.includes('text/html')){
  await response.body?.cancel();
  throw new Error('Вместо файла получена страница доступа Google Диска.');
 }
 let bytes=0;
 // Stream to the browser's Blob storage without constructing a file-sized JS buffer.
 const stream=response.body.pipeThrough(new TransformStream<Uint8Array,Uint8Array>({
  transform(chunk,controller){
   bytes+=chunk.byteLength;
   if(bytes>size||bytes>MAX_FILE_BYTES)throw new Error('Размер файла изменился. Повторите загрузку.');
   progress(name,bytes,size);
   controller.enqueue(chunk);
  }
 }),{signal});
 const blob=await new Response(stream).blob();
 signal.throwIfAborted();
 if(blob.size!==size)throw new Error('Загрузка прервана. Повторите попытку.');
 return new File([blob],name,{type,lastModified:Date.parse(meta.modifiedTime)||Date.now()});
}
