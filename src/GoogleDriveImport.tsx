import {useEffect,useRef,useState} from 'react';
import {downloadDrive,parseDriveLink} from './googleDrive';

export function GoogleDriveImport({ready,allow,add}:{ready:boolean;allow:()=>boolean;add:(file:File)=>Promise<void>}){
 const [url,setUrl]=useState(''),[key,setKey]=useState(''),[settings,setSettings]=useState(false);
 const [error,setError]=useState(''),[status,setStatus]=useState('');
 const current=useRef<AbortController|null>(null);
 useEffect(()=>()=>current.current?.abort(),[]);
 async function submit(){
  if(!ready||current.current)return;
  setError('');
  try{parseDriveLink(url)}catch{setError('Вставьте ссылку на отдельный файл Google Диска.');return}
  if(!key.trim()){setSettings(true);return}
  if(!allow())return;
  const controller=current.current=new AbortController();
  setStatus('Проверка ссылки…');
  try{
   let last=-1;
   const file=await downloadDrive(url,key,controller.signal,(name,bytes,size)=>{
    const percent=Math.floor(bytes*100/size);
    if(percent!==last)setStatus(name+' · '+percent+'%');
    last=percent;
   });
   controller.signal.throwIfAborted();
   setStatus('Добавление в очередь…');
   await add(file);
   setUrl('');
  }catch(e){
   if(!controller.signal.aborted)setError(e instanceof Error&&!(e instanceof TypeError)?e.message:'Не удалось скачать файл. Проверьте соединение и настройки доступа.');
  }finally{setStatus('');current.current=null}
 }
 return <form className="drive" onSubmit={e=>{e.preventDefault();void submit()}}>
  <div className="drive-line">
   <label><svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" aria-hidden="true">
    <path d="M8.5 3h7L23 16l-3.5 6h-15L1 16zM8.5 3 16 16M4.5 22 12 9M8 16h15"/></svg>
    <input type="url" aria-label="Ссылка на файл Google Диска" placeholder="Вставьте ссылку на файл Google Диска" autoComplete="off" disabled={!!status} value={url} onChange={e=>{setUrl(e.target.value);setError('')}}/>
   </label>
   {status?<button className="secondary" type="button" disabled={status==='Добавление в очередь…'} onClick={()=>current.current?.abort()}>Отменить</button>:
    <button className="secondary" disabled={!ready||!url.trim()}>Добавить файл</button>}
  </div>
  {settings&&<label className="drive-key">Для общедоступных файлов нужен ключ Google Drive API. Он хранится только до закрытия или обновления вкладки.
   <input type="password" aria-label="Ключ Google Drive API" placeholder="Ключ Google Drive API" autoComplete="off" value={key} onChange={e=>setKey(e.target.value)}/>
   <button type="button" className="secondary" onClick={()=>setSettings(false)}>Скрыть</button></label>}
  {status&&<small role="status">{status}</small>}
  {error&&<small role="alert">{error} <button type="button" className="secondary" onClick={()=>setSettings(true)}>Настройки доступа</button></small>}
 </form>
}
