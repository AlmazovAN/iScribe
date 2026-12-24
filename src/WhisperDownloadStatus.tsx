import type {WhisperDownloadProgress} from './ml/manager';

export function WhisperDownloadStatus({name,cached,active,download,size}:{
 name:string;cached:boolean|undefined;active:boolean;download?:WhisperDownloadProgress;size?:number;
}){
 const preparing=download&&['waiting','loading','initializing','checking'].includes(download.phase);
 const saved=cached??download?.cachedAfter;
 const bytes=preparing?download.loadedBytes??0:active||saved?download?.loadedBytes??size:0;
 const total=download?.totalBytes;
 // File sizes may be revised during loading. Reserve the full bar for completion.
 const percent=total&&total>0?Math.min(99,100*(bytes??0)/total):undefined;
 const label=preparing?'Подготовка '+name:'Файлы '+name;
 return <div className="download-status" role="status">
  <div className="badges">
   <span className={saved?'positive':''}>{saved===undefined?'Проверка…':saved?'В кэше':'Не в кэше'}</span>
   <span className={active?'positive':''}>{active?'Готово':'Не готово'}</span>
   <span>{bytes===undefined?'—':Math.round(bytes/1024**2).toLocaleString('ru-RU')} МБ</span>
  </div>
  {preparing&&percent===undefined
   ?<span className="model-loading" role="progressbar" aria-label={label}/>
   :<progress max={100} value={preparing?percent:saved||active?100:0} aria-label={label}/>}
 </div>;
}
