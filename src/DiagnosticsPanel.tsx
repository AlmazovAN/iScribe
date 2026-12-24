import {useRef} from 'react';

export function DiagnosticsPanel({logging,ready,canDownload,onToggle,onLog}:{
 logging:boolean;ready:boolean;canDownload:boolean;onToggle:(enabled:boolean)=>void;onLog:()=>void;
}){
 const dialog=useRef<HTMLDialogElement>(null);
 return <>
  <button className="diagnostics-link" aria-haspopup="dialog" onClick={()=>dialog.current?.showModal()}>Диагностика</button>
  <dialog ref={dialog} aria-labelledby="diagnostics-title" onClick={event=>{
   if(event.target===event.currentTarget)dialog.current?.close();
  }}>
   <div className="diagnostics-panel">
    <h2 id="diagnostics-title">Диагностика</h2>
    <label className="toggle">
     <input type="checkbox" role="switch" aria-label="Логирование" checked={logging} disabled={!ready} onChange={event=>onToggle(event.currentTarget.checked)}/>
     <span aria-hidden="true"/>
    </label>
    <button className="diagnostics-download" disabled={!canDownload} onClick={onLog}>Скачать JSON</button>
    <button className="close-dialog" aria-label="Закрыть" onClick={()=>dialog.current?.close()}>×</button>
   </div>
  </dialog>
 </>;
}
