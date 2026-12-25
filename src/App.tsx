import {modes,type Enhancement} from './enhance';
import {useCallback,useEffect,useMemo,useRef,useState,useSyncExternalStore} from 'react';
import './style.css';
import {WhisperDownloadStatus} from './WhisperDownloadStatus';
import {registerOfflineShell} from './offline';
import {DiagnosticsPanel} from './DiagnosticsPanel';
import {orderQueue,validQueueOrder,type QueuePriority} from './queueManager';
import {JobRunner} from './jobRunner';
import {performanceLabels} from './performance/profiles';
import {GoogleDriveImport} from './GoogleDriveImport';
import {mediaAccept} from './audio';
import {JobRow} from './JobRow';
import {useModels} from './useModels';
import {useProtection} from './useProtection';
import type {AsrModelId} from './ml/manager';
import type {JobParams} from './jobs';
declare const __ISCRIBE_BUILD_SHA__:string;
const buildRevision=typeof __ISCRIBE_BUILD_SHA__==='string'&&__ISCRIBE_BUILD_SHA__!=='unavailable'?__ISCRIBE_BUILD_SHA__.slice(0,7):'недоступен';
declare const __ISCRIBE_NOTICES_URL__:string;
const models=[
 {id:'whisper-base',name:'Whisper Base',description:'Короткие созвоны',speed:3,accuracy:1},
 {id:'whisper-small',name:'Whisper Small',description:'Повседневные совещания',speed:2,accuracy:2},
 {id:'whisper-large-v3',name:'Whisper Large v3',description:'Экспериментальная',speed:1,accuracy:3},
 {id:'gigaam-v4-rnnt',name:'GigaAM v4 RNN-T',description:'Повседневные совещания на русском языке',speed:3,accuracy:4},
 {id:'gigaam-multilingual-v2',name:'GigaAM Multilingual v2',description:'Совещания на разных языках',speed:2,accuracy:4}
] as const;
const tabKey='iscribe:preferences:'+location.pathname;
function readTabPreferences(){
 const defaults={model:'gigaam-v4-rnnt' as AsrModelId,logging:false,gpu:true};
 try{
  // A new tab can inherit a copy of the opener's session storage.
  const navigation=performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming|undefined;
  if(navigation?.type!=='reload')return defaults;
  const saved=JSON.parse(sessionStorage.getItem(tabKey)??'null');
  return {model:models.find(m=>m.id===saved?.model)?.id??defaults.model,logging:saved?.logging===true,gpu:saved?.gpu!==false};
 }catch{return defaults}
}
function saveTabPreferences(model:AsrModelId,logging:boolean,gpu:boolean){
 try{sessionStorage.setItem(tabKey,JSON.stringify({model,logging,gpu}))}catch{/* Storage may be blocked for local files. */}
}
function Rating({label,value}:{label:'Скорость'|'Точность';value:number}){
 const title=label+' · '+value+' из 4';
 return <span className="rating" role="img" aria-label={title} title={title}>
  <svg viewBox="0 0 24 24" aria-hidden="true">
   {label==='Скорость'?<path d="M14 2 3 14h8l-1 8 11-13h-8z"/>:
    <><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/></>}
  </svg>
  {[1,2,3,4].map(n=><i key={n} className={n<=value?'filled':''}/>)}
 </span>;
}
const waveform=[4,8,5,12,20,11,7,18,30,44,24,16,29,53,66,33,20,14,24,12,8,15,34,48,25,17,30,60,78,50,27,42,21,13,6,12,18,33,17,9,6,4];
export function App({createRunner}:{createRunner?:()=>JobRunner}={}){
 const [runner]=useState(()=>createRunner?createRunner():new JobRunner());
 const state=useSyncExternalStore(runner.subscribe,runner.snapshot,runner.snapshot);
 const [initial]=useState(readTabPreferences);
 const [selected,setSelected]=useState<AsrModelId>(initial.model);
 const [gpu,setGpu]=useState(initial.gpu);
 const changeGpu=(enabled:boolean)=>{
  if(state.busy||gpu===enabled)return;
  setGpu(enabled);
  saveTabPreferences(selected,state.logging,enabled);
  runner.manager.gigaGpu=enabled;
  if(runner.manager.active==='gigaam-v4-rnnt')void runner.prepare('gigaam-v4-rnnt');
 };
 const selectModel=(id:AsrModelId)=>{
  saveTabPreferences(id,state.ready?state.logging:initial.logging,gpu);
  setSelected(id);
 };
 const [language,setLanguage]=useState<'ru'|'en'>('ru');
 const performanceMode=state.performanceMode;
 const [diarize,setDiarize]=useState(true);
 const [clustering,setClustering]=useState<'js'|'rust'>('js');
 const [enhancement,setEnhancement]=useState<Enhancement>('off');
 const changeEnhancement=useCallback((id:string,value:Enhancement)=>runner.setEnhancement(id,value),[runner]);
 const [drag,setDrag]=useState(false),[error,setError]=useState('');
 const [cancelTarget,setCancelTarget]=useState<string|null>(null);
 const openCancel=()=>{setCancelTarget(state.activeId);setCancelOpen(true)};
 const [cancelOpen,setCancelOpen]=useState(false),[removeId,setRemoveId]=useState<string|null>(null);
 const cancelDialog=useRef<HTMLDialogElement>(null),removeDialog=useRef<HTMLDialogElement>(null);
 const input=useRef<HTMLInputElement>(null);
 const modelState=useModels(runner.manager,state.busy,state.speakerDownload);
 const modelBusy=state.busy;
 useProtection(state.busy,state.activeId);
 useEffect(()=>{
  runner.manager.gigaGpu=initial.gpu;
  saveTabPreferences(initial.model,initial.logging,initial.gpu);
  void runner.init({logging:initial.logging,autoResume:true});
  void registerOfflineShell();
 },[runner,initial]);
 useEffect(()=>{if(cancelOpen)cancelDialog.current?.showModal();else cancelDialog.current?.close()},[cancelOpen]);
 useEffect(()=>{if(removeId)removeDialog.current?.showModal();else removeDialog.current?.close()},[removeId]);
 const params=useMemo<JobParams>(()=>({model:selected,language,diarize,clustering,enhancement}),[selected,language,diarize,clustering,enhancement]);
 const largeAllowed=useCallback(()=>window.confirm('Whisper Large v3 — экспериментальная модель. Несколько ГБ загрузки и высокий расход памяти могут привести к закрытию вкладки. Продолжить?'),[]);
 const start=useCallback((id:string)=>{
  const current=runner.snapshot();
  const job=current.jobs.find(j=>j.id===id);
  if(!job)return;
  if(validQueueOrder(job.queueOrder)&&!current.busy){
   if(job.params.model==='whisper-large-v3'&&!largeAllowed())return;
   runner.resumeQueue();
   return;
  }
  if((job.stage==='waiting'?selected:job.params.model)==='whisper-large-v3'&&!largeAllowed())return;
  runner.enqueue(id,params);
 },[runner,params,selected,largeAllowed]);
 const imports=useRef(Promise.resolve());
 const add=(files:FileList)=>{
  if(!files.length||(selected==='whisper-large-v3'&&!largeAllowed()))return;
  void importFiles(Array.from(files));
 };
 const importFiles=(batch:File[])=>{
  setError('');
  imports.current=imports.current.then(()=>runner.add(batch,params,true))
   .catch(e=>setError(e instanceof Error?e.message:'Не удалось сохранить аудиозапись.'));
  void navigator.storage?.persist?.().catch(()=>false);
  return imports.current;
 };
 const download=useCallback((id:string,variant:'plain'|'time'|'speakers')=>{void runner.export(id,variant).catch(e=>setError(e instanceof Error?e.message:String(e)))},[runner]);
 const downloadDiagnostics=()=>{try{runner.exportDiagnostics()}catch(e){setError(e instanceof Error?e.message:String(e))}};
 const queue=orderQueue(state.jobs.filter(job=>validQueueOrder(job.queueOrder)&&job.stage!=='done'),state.activeId);
 const resumableId=state.ready&&!state.busy?queue[0]?.id:undefined;
 const countdownId=state.autoResumePending?resumableId:undefined;
 useEffect(()=>{
  if(!countdownId)return;
  const timer=window.setTimeout(()=>runner.resumeRestoredQueue(countdownId),10000);
  return ()=>window.clearTimeout(timer);
 },[runner,countdownId]);
 const changePriority=useCallback((id:string,priority:QueuePriority)=>runner.setQueuePriority(id,priority),[runner]);
 const queuePositions=new Map(queue.map((job,index)=>[job.id,index+1]));
 const outsideQueue=state.jobs.filter(job=>!queuePositions.has(job.id));
 const orderedJobs=[...queue,...outsideQueue.filter(job=>!job.asrComplete),
  ...outsideQueue.filter(job=>job.asrComplete).sort((a,b)=>a.updated-b.updated)];
 const trash=useCallback((id:string)=>{
  const current=runner.snapshot();
  if(current.activeId===id){setCancelTarget(id);setCancelOpen(true)}
  else if(current.jobs.some(j=>j.id===id&&j.queueOrder!==undefined&&j.stage!=='done'))runner.dequeue(id);
  else setRemoveId(id);
 },[runner]);
 const renderModel=(m:typeof models[number])=><article className={'model '+(selected===m.id?'selected':'')} key={m.id}>
     <label className="model-name"><input type="radio" name="model" checked={selected===m.id} onChange={()=>{
      selectModel(m.id);
      if(m.id==='whisper-base'&&!modelBusy&&runner.manager.active!==m.id&&!modelState.cached[m.id])void runner.prepare(m.id);
     }}/><strong>{m.name}</strong></label>
     <span className="model-description">{m.description}</span>
     <div className="ratings"><Rating label="Скорость" value={m.speed}/><Rating label="Точность" value={m.accuracy}/></div>
     {m.id==='gigaam-v4-rnnt'?<>
      <div className="segmented-setting" style={{alignSelf:"flex-start",width:"max-content",maxWidth:"100%",marginBottom:8,gridColumn:"1 / -1"}} role="group" aria-label="Устройство GigaAM v4 RNN-T">
       <button type="button" aria-pressed={gpu} disabled={modelBusy||!state.ready} onClick={()=>changeGpu(true)} title="WebGPU для энкодера, при недоступности — CPU">GPU</button>
       <button type="button" aria-pressed={!gpu} disabled={modelBusy||!state.ready} onClick={()=>changeGpu(false)} title="Только CPU (WASM)">CPU</button>
      </div>
      {gpu&&runner.manager.active===m.id&&state.backend==='wasm'&&<small>Работает на CPU</small>}
     </>:m.id==='gigaam-multilingual-v2'?<small>Экспериментальная · CPU</small>:null}
     <WhisperDownloadStatus name={m.name} size={modelState.sizes[m.id]} cached={modelState.cached[m.id]} active={runner.manager.active===m.id} download={modelState.downloads[m.id]}/>
     {(m.id==='gigaam-v4-rnnt'||m.id==='gigaam-multilingual-v2')&&runner.manager.active===m.id&&modelState.cached[m.id]===false&&<small>Модель доступна до выгрузки. Для работы офлайн проверьте доступ к хранилищу и повторите загрузку.</small>}
     <div className="model-actions">
     <button className="secondary" disabled={modelBusy||(selected===m.id&&runner.manager.active===m.id)} onClick={()=>{if(m.id==='whisper-large-v3'&&!largeAllowed())return;selectModel(m.id);void runner.prepare(m.id)}}>{modelState.downloads[m.id]?.phase==='waiting'?'Ожидание вкладки':
      modelState.downloads[m.id]?.phase==='loading'?'Подготовка…':
      modelState.downloads[m.id]?.phase==='initializing'||modelState.downloads[m.id]?.phase==='checking'?'Подготовка…':
      selected===m.id&&runner.manager.active===m.id?'Выбрана · используется':
      modelState.cached[m.id]?(selected===m.id?'Выбрана · в кэше':'Выбрать'):'Скачать'}</button>
     <button type="button" className="clear-model" aria-label={'Очистить кэш '+m.name}
      title={'Очистить кэш '+m.name+(modelState.partial[m.id]?' · неполная загрузка':'')}
      disabled={modelBusy||state.speakerDownload!=='idle'||!(modelState.cached[m.id]||modelState.partial[m.id])}
      onClick={()=>{
       if(window.confirm('Удалить файлы '+m.name+' с устройства? Для повторного использования потребуется скачать модель заново. Записи, текст и другие модели сохранятся.'))void runner.clearModel(m.id,m.name);
      }}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
       <path d="m19 2-8 9m-3 1 3-2 4 4-2 3zM8 12c-1 3-3 4-6 5 3 4 8 5 13 4l-2-4M7 20l2-2m2 3 1-2"/>
       <path d="M5 2q0 3-3 3 3 0 3 3 0-3 3-3-3 0-3-3Zm15 7q0 2-2 2 2 0 2 2 0-2 2-2-2 0-2-2Z"/>
      </svg>
     </button>
     </div>
    </article>;
 const speakerButton=state.speakerDownload==='pending'?(state.activeId?'После текущей записи':'После текущей операции'):
  state.speakerDownload==='loading'?'Загрузка комплекта…':
  modelState.speakers.ready?'Скачано':'Скачать комплект';
 return <>
 <div className="app" data-iscribe-render-mode="static">
  <header><a className="brand" href="./"><span className="mark">iS</span>iScribe</a><span className="local"><i/>Обработка на вашем устройстве</span></header>
  <main>
   <section className="intro"><p className="eyebrow">ИЗ ЗАПИСИ — В ТЕКСТ</p><h1>Лишнее уходит.<span> Нужное остаётся</span></h1><p>Добавьте записи. Получайте текст, время и спикеров — по мере готовности.</p></section>
   <section className="panel audio-panel"><div className="panel-heading"><h2>Аудиозаписи <span className="count">{state.jobs.length}</span></h2><div className="heading-actions">
    {state.busy&&state.activeId===null&&<button type="button" className="trash-button" onClick={openCancel} aria-label="Отменить операцию" title="Отменить операцию"><span className="stop-icon" aria-hidden="true"/></button>} </div></div>
    <div className={'drop '+(drag?'drag':'')} onDragOver={e=>{e.preventDefault();setDrag(true)}} onDragLeave={()=>setDrag(false)} onDrop={e=>{e.preventDefault();setDrag(false);if(state.ready)add(e.dataTransfer.files)}}><span className="waveform" aria-hidden="true">{[...waveform,...waveform.slice().reverse()].map((height,index)=><i key={index} style={{height:height+'%'}}/>)}</span><div><h3>Перетащите аудио или видео сюда</h3><p>Или выберите файлы на компьютере</p></div><button className="secondary" disabled={!state.ready} onClick={()=>input.current?.click()}>Выбрать файлы</button><input ref={input} type="file" multiple accept={mediaAccept} aria-label="Выбрать аудиозаписи" onChange={e=>{if(e.target.files)add(e.target.files);e.target.value=''}}/></div>
    <GoogleDriveImport ready={state.ready} allow={()=>selected!=='whisper-large-v3'||largeAllowed()} add={file=>importFiles([file])}/>
    {!state.ready&&<p role="status">Восстанавливаем сохранённые задания…</p>}
    <div className="file-list">{orderedJobs.map((job,index)=><JobRow canResume={resumableId===job.id} countdown={countdownId===job.id} rowNumber={index+1} key={job.id} job={job} active={state.activeId===job.id} activeWindows={state.activeId===job.id?state.activeWindows:undefined} speakerOverlap={state.activeId===job.id?state.speakerOverlap:undefined} onStart={start} onExport={download} onTrash={trash} queuePosition={queuePositions.get(job.id)} onPriority={changePriority} onEnhancement={changeEnhancement}/>)}</div>
    {!state.jobs.length&&state.ready&&<p className="empty-list">Добавленные записи появятся здесь. До 1 ГБ. Разделение говорящих запускается параллельно с Whisper при наличии ресурсов.</p>}
   </section>
   <section className="panel model-panel" aria-label="Модели и настройки"><div className="panel-heading"><h2>Модель распознавания</h2><div className="model-settings"><div className="setting-group"><span>Кластеризация:</span><div className="segmented-setting" role="group" aria-label="Кластеризация"><button type="button" aria-pressed={clustering==='js'} onClick={()=>setClustering('js')} title="Проверенная JavaScript-кластеризация">JS</button><button type="button" aria-pressed={clustering==='rust'} onClick={()=>setClustering('rust')} title="Экспериментальная Rust/WASM-кластеризация; при ошибке — JS">RUST</button></div></div><div className="setting-group"><span>Производительность:</span><div className="segmented-setting" role="group" aria-label="Производительность">{([{id:'eco',label:'Экономичная'},{id:'medium',label:'Средняя'},{id:'max',label:'Максимальная'}] as const).map(mode=><button type="button" key={mode.id} aria-pressed={performanceMode===mode.id} onClick={()=>runner.setPerformanceMode(mode.id)}>{mode.label}</button>)}</div></div><div className="setting-group"><span>Язык:</span><div className="segmented-setting" role="group" aria-label="Язык"><button type="button" aria-pressed={language==='ru'} onClick={()=>setLanguage('ru')}>RUS</button><button type="button" aria-pressed={language==='en'} onClick={()=>setLanguage('en')}>ENG</button></div></div></div></div>
    <div className="models">{models.slice(0,3).map(renderModel)}
    <article className={'model speakers '+(diarize?'enabled':'')}><label className="model-name"><strong>Разделение говорящих</strong><span className="toggle">
     <input type="checkbox" role="switch" checked={diarize} onChange={e=>setDiarize(e.target.checked)} aria-label="Разделять говорящих"/>
     <span aria-hidden="true"/>
    </span></label>
    <div className="speaker-cache" role="status">Pyannote {modelState.speakers.segmentation.toLowerCase()} · WeSpeaker {modelState.speakers.embedding.toLowerCase()}</div>
    <div className="improve"><strong>Улучшение записи</strong>
     <div role="group" aria-label="Улучшение записи">{(Object.keys(modes) as Enhancement[]).map(mode=>
      <button key={mode} type="button" aria-pressed={enhancement===mode} onClick={()=>setEnhancement(mode)}
       title={{off:'Без обработки',auto:'Мягкое подавление шума и гула',max:'Дополнительно выравнивать громкость и сглаживать щелчки'}[mode]}>{modes[mode]}</button>)}</div>
    </div><button className="secondary" disabled={state.speakerDownload!=='idle'||modelState.speakers.ready} onClick={()=>void runner.preloadSpeakers()}>{speakerButton}</button></article>
    {models.slice(3).map(renderModel)}
    </div>
     {state.busy&&<p className="next-settings">Модель, язык, спикеры и кластеризация применятся к следующим заданиям. Производительность — на границе следующего окна.{state.activeResourcePolicy&&<> Текущий режим: {performanceLabels[state.activeResourcePolicy.requested]}.{state.activeResourcePolicy.reasons.includes('recovery-cap')?' Ограничен после сбоя Worker/GPU.':''}{state.activeResourcePolicy.requested!==performanceMode?' Новый режим ожидает применения.':''}</>}</p>}
   </section>
   {(error||state.notice)&&<p className="notice" role="alert">{error||state.notice}</p>}
   <div className="runtime-bar" role="status"><span className={'activity '+(state.busy?'working':'')}/><strong>{state.busy?(state.activeId?'Обработка записи':state.operation||'Подготовка модели'):'Готов к работе'}</strong></div>
   {runner.manager.gpuProfilingEnabled&&<p className="next-settings">Диагностический режим WebGPU включён. Замеры могут снижать скорость.</p>}
   <p className="privacy">Аудио и результаты сохраняются в этом браузере на вашем устройстве. Перезагрузка остановит вычисления; сохранённую работу можно продолжить. Не очищайте данные сайта до скачивания результатов.</p>
  </main>
  <footer><strong>iScribe</strong><span>Локально. Под вашим контролем.</span><span className="release-id" title="Сборка не прошла аппаратную приёмку">Тестовая сборка · {buildRevision}</span><DiagnosticsPanel logging={state.logging} ready={state.ready} canDownload={runner.hasDiagnostics()} onToggle={enabled=>{saveTabPreferences(selected,enabled,gpu);void runner.setLogging(enabled)}} onLog={downloadDiagnostics}/><a href={__ISCRIBE_NOTICES_URL__} target="_blank" rel="noreferrer">Модели и лицензии</a></footer>
  <dialog ref={cancelDialog} onCancel={()=>setCancelOpen(false)} onClose={()=>setCancelOpen(false)}><h2>{cancelTarget?'Убрать запись из очереди?':'Отменить текущую операцию?'}</h2><p>{cancelTarget?'Обработка остановится. Исходная запись и сохранённый текст останутся доступны.':'Текущая подготовка моделей будет остановлена.'}</p><div className="dialog-actions"><button className="start" autoFocus onClick={()=>setCancelOpen(false)}>Продолжить обработку</button><button className="cancel" onClick={()=>{if(runner.snapshot().activeId===cancelTarget)runner.cancel();else setError('Задача уже завершена. Следующая задача не отменена.');setCancelOpen(false)}}>Отменить задачу</button></div></dialog>
  <dialog ref={removeDialog} onCancel={()=>setRemoveId(null)} onClose={()=>setRemoveId(null)}><h2>Удалить запись и результаты?</h2><p>Исходное аудио и сохранённый текст этой записи будут удалены из браузера.</p><div className="dialog-actions"><button className="secondary" autoFocus onClick={()=>setRemoveId(null)}>Оставить</button><button className="cancel" onClick={()=>{if(removeId)void runner.remove(removeId).catch(e=>setError(e instanceof Error?e.message:'Не удалось удалить запись.'));setRemoveId(null)}}>Удалить</button></div></dialog>
 </div>
 </>;
}
