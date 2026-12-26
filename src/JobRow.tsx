import {modes,type Enhancement} from './enhance';
import {memo,useMemo} from 'react';
import type {Job} from './jobs';
import type {ActiveWindows,SpeakerOverlapProgress} from './jobRunner';
import {isRunning,audioWindows} from './jobs';
import {checkpointProgress} from './recognitionProgress';
import {validateSpeechPlan} from './speechSegmentation';
import {formatTime} from './formatTranscript';
import {queuePriority,type QueuePriority} from './queueManager';
function ExportIcon({variant}:{variant:'plain'|'time'|'speakers'}){
 return <span className="export-icon" aria-hidden="true">
  <svg viewBox="0 0 24 24">
   <path d="M4 10V2h10l6 6v2m-6-8v6h6M4 20v2h16v-2"/>
   <text x="12" y="18" textAnchor="middle" fill="currentColor" stroke="none" fontSize="10" fontWeight="800">TXT</text>
  </svg>
  {variant!=='plain'&&<svg viewBox="0 0 24 24">
   <circle cx="12" cy="14" r="8.5"/><path d="M10 2h4m-2 0v3m6 2 2-2M10 18V10l6 2-6 2"/>
  </svg>}
  {variant==='speakers'&&<svg viewBox="0 0 24 24">
   <circle cx="9" cy="8" r="3.5"/><path d="M2 20v-1a7 5 0 0 1 14 0v1M16 5a3.5 3.5 0 0 1 0 7m2 3q4 1 4 5"/>
  </svg>}
 </span>;
}
export const JobRow=memo(function JobRow({job,canResume,countdown,rowNumber,active,activeWindows,speakerOverlap,onStart,onExport,onTrash,queuePosition,onPriority,onEnhancement}:{job:Job;onEnhancement?:(id:string,value:Enhancement)=>void;canResume?:boolean;countdown?:boolean;rowNumber?:number;active:boolean;activeWindows?:ActiveWindows;speakerOverlap?:SpeakerOverlapProgress;onStart:(id:string)=>void;onExport:(id:string,variant:'plain'|'time'|'speakers')=>void;onTrash:(id:string)=>void;queuePosition?:number;onPriority?:(id:string,priority:QueuePriority)=>void}){
 const queued=queuePosition!==undefined&&!active,running=isRunning(job.stage);
 const textSegments=job.volatileSegments??job.segments;
 const queuedResults=Object.values(job.asrQueue??{});
 const gaps=queuedResults.filter(r=>r.gap).length;
 const ready=queuedResults.filter(r=>r.result).length;
 const hasText=useMemo(()=>textSegments.some(s=>s.text.trim()),[textSegments])||ready>0||gaps>0;
 const hasSpeakers=useMemo(()=>Boolean(job.speakerSegments?.some(s=>s.text.trim())),[job.speakerSegments]);
 const lastTextEnd=useMemo(()=>job.segments.reduce((end,segment)=>Number.isFinite(segment.end)?Math.max(end,segment.end):end,0),[job.segments]);
 const duration=job.duration,validDuration=typeof duration==='number'&&Number.isFinite(duration)&&duration>0;
 const samples=validDuration?Math.round(duration*16000):0;
 const windows=useMemo(()=>job.windowPlan!==undefined
  ?(validateSpeechPlan(job.windowPlan,samples)?job.windowPlan.windows:[])
  :Number.isSafeInteger(samples)&&(samples<=3600*16000||Math.ceil(samples/(25*16000))<=job.size)?audioWindows(samples,true):[],[samples,job.size,job.windowPlan]);
 const progress=windows.length&&Number.isInteger(job.nextWindow)&&job.nextWindow>=0&&job.nextWindow<=windows.length?checkpointProgress(windows,job.nextWindow):null;
 const pendingSpeakers=job.stage==='done'&&job.asrComplete&&job.params.diarize&&!job.speakerSegments;
 const retry=pendingSpeakers||job.stage==='partial'||job.stage==='error'||job.stage==='interrupted'||job.stage==='cancelled';
 const status=
  active&&queuePosition!==undefined&&job.stage!=='recognizing'&&!job.asrComplete?'Ожидание окружения':
  active&&(job.stage==='recognizing'||job.stage==='speakers')?'Распознавание':
  queued?'Ожидание очереди':
  job.asrComplete?'Распознано':
  job.stage==='waiting'?'Ожидание запуска':job.status;
 const hasMeter=running||queued||job.nextWindow>0||Boolean(job.asrQueue);
 const timeline=(seconds:number)=>progress
  ?`${formatTime(seconds)} / ${formatTime(progress.totalSeconds)}`:'—';
 const timeCodeEnd=Math.min(progress?.seconds??0,lastTextEnd);
 const savedTimeCodes=job.segments.length;
 const timeCodesComplete=job.asrComplete||Boolean(progress&&progress.completedWindows===progress.totalWindows);
 const totalTimeCodes=timeCodesComplete?savedTimeCodes
  :savedTimeCodes>0&&progress&&progress.seconds>0?Math.ceil(savedTimeCodes*progress.totalSeconds/progress.seconds):'—';
 const timeCodePercent=typeof totalTimeCodes==='number'&&totalTimeCodes>0?100*savedTimeCodes/totalTimeCodes:null;
 const showWindows=job.params.model.startsWith('gigaam-');
 const devices=[activeWindows?.wasm&&'WASM '+activeWindows.wasm,activeWindows?.wasm2&&'WASM '+activeWindows.wasm2,
  activeWindows?.webgpu&&'WebGPU '+activeWindows.webgpu,activeWindows?.webgpu2&&'WebGPU '+activeWindows.webgpu2].filter(Boolean);
 const backend=job.backend==='webgpu'?'WebGPU':job.backend==='wasm'?'WASM':job.backend;
 const notes=[job.fullFrameRecoveryExpectedSamples!==undefined&&'восстановление кадров',job.windowPlan&&'адаптивные окна'].filter(Boolean).join(' · ');
 const timeCodesTitle=timeCodesComplete?'Итоговое число сохранённых фрагментов и последняя временная метка'
  :totalTimeCodes==='—'?'Общее число фрагментов пока неизвестно'
  :'Общее число фрагментов оценено по уже сохранённой части записи';
 const overlap=active?speakerOverlap:undefined;
 const speakerPercent=overlap?.state==='running'?overlap.percent:overlap?.state==='ready'?100:job.stage==='speakers'?(job.percent===null?null:Math.max(0,Math.min(job.percent,100))):job.speakerSegments?100:0;
 const speakerTime=progress&&speakerPercent!==null?progress.totalSeconds*speakerPercent/100:null;
 const detectedSpeakerCount=job.diagnostics?.speakerCount;
 const speakerCount=job.stage!=='speakers'&&job.speakerSegments&&typeof detectedSpeakerCount==='number'&&Number.isSafeInteger(detectedSpeakerCount)&&detectedSpeakerCount>=0?detectedSpeakerCount:'—';
 const percentText=(value:number|null)=>value===null||!Number.isFinite(value)?'—':Math.max(0,Math.min(100,value)).toLocaleString('ru-RU',{maximumFractionDigits:1})+'%';
 const recovering=queuedResults.some(r=>!r.result&&(r.attempts>1||r.gap))||Boolean(job.asrQueue&&job.error);
 const deferred=overlap?.reason?.startsWith('восстановление')||recovering?'восстановление':
  overlap?.reason??(overlap?.state==='fallback'?'сбой Speakers':null);
 const speakerStatus=!job.params.diarize?'Отключено':overlap?.state==='running'?(job.asrComplete?'CPU · ':'Параллельно · CPU · ')+percentText(speakerPercent):overlap?.state==='ready'?'Готово · 100%':!job.asrComplete?(deferred?'ожидание · '+deferred:'ожидание'):null;
 const detail=job.stage==='recognizing'?(job.error?'Восстановление Worker · повтор окна':overlap?.state==='running'?'Whisper + Speakers параллельно':overlap?.state==='ready'?'Speakers готов · ожидание текста':null):
  queued&&job.status==='В очереди'?null:job.status;
 const recognized=job.asrComplete&&!active&&!queued;
 const highPriority=queuePriority(job.queuePriority)==='high';
 const priorityLabel=highPriority?'Обычный приоритет':'Повысить приоритет';
 const number=rowNumber??queuePosition??1;
 const trashLabel=(queuePosition!==undefined||active?'Убрать из очереди':'Удалить запись')+' · '+job.name;
 return <article className={'file-row '+(active?'active':'')} aria-label={job.name}>
  <div className="file-info">
   <span className={recognized?'file-icon file-recognized':'file-icon'} aria-hidden="true">
    <svg viewBox="0 0 24 24"><path d={recognized?'M4 12l5 5L20 6':'M8 5v14l11-7z'}/></svg>
   </span>
   <div>
   <div className="file-queue-status">
    <span className="file-queue-number" aria-label={'Номер записи: '+number}>{number}</span>
    <strong>{status} · {job.params.language} ·</strong>
    <span className="file-model">{job.params.model.replace('whisper-','Whisper ').replace('gigaam-v4-rnnt','GigaAM v4 RNN-T').replace('gigaam-multilingual-v2','GigaAM Multilingual v2')}</span>
    {!(showWindows&&active&&job.stage==='recognizing')&&backend&&<span className="file-model file-backend">{backend}</span>}
    {queuePosition!==undefined&&job.queuePriority==='high'&&<small>Высокий приоритет</small>}
   </div>
   {job.asrQueue&&<span className="file-state-detail" role="status">Готово окон {job.nextWindow+ready} из {windows.length} · пропусков {gaps}</span>}
   {detail&&status!==detail&&<span className="file-state-detail" role="status" aria-live="polite">{detail}</span>}
   <span className="file-title" title={job.name}>{job.name}</span><small>{validDuration?`${Math.floor(duration/60)} мин ${Math.floor(duration%60)} с`:'Длительность уточняется'} · {(job.size/1024/1024).toLocaleString('ru-RU',{maximumFractionDigits:1})} МБ · потоковый режим</small>
   {onEnhancement&&!active&&['waiting','queued'].includes(job.stage)&&!job.decoderIdentity&&!job.nextWindow&&!job.recoveryLedger&&!job.asrComplete?
    <label className="row-improve">Улучшение записи <select value={job.params.enhancement??'off'} onChange={e=>onEnhancement(job.id,e.target.value as Enhancement)}>
     {Object.entries(modes).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
    :job.params.enhancement&&job.params.enhancement!=='off'?<small>Улучшение записи · {modes[job.params.enhancement]}</small>:null}</div></div>
  <div className="file-state">
   {(hasMeter||showWindows)&&<dl className="file-progress-metrics">
    <dt>{job.params.model.startsWith('gigaam-')?'GigaAM:':'Whisper:'}</dt><dd title="Непрерывная часть текста от начала записи">{progress?`${progress.completedWindows}/${progress.totalWindows} (${timeline(progress.seconds)})`:'—'} <span className="metric-percent">{percentText(progress?.percent??null)}</span></dd>
    {showWindows&&<><dt>Окна:</dt><dd className="active-windows">{(active&&job.stage==='recognizing'&&devices.join(' · '))||'—'}</dd></>}
    <dt>Time codes:</dt><dd title={timeCodesTitle}>{savedTimeCodes}/{totalTimeCodes} ({timeline(timeCodeEnd)}) <span className="metric-percent">{percentText(timeCodePercent)}</span></dd>
    <dt>Speakers:</dt><dd title="Число кластеров говорящих после завершения диаризации; до результата неизвестно. Время и процент во время работы — оценка по прогрессу стадий, не измеренная длительность обработанного аудио.">{speakerStatus??<>{speakerCount} ({speakerTime===null?'—':((job.stage==='speakers'||overlap?.state==='running')&&speakerPercent!==null&&speakerPercent>0&&speakerPercent<100?'≈ ':'')+timeline(speakerTime)}) <span className="metric-percent">{percentText(speakerPercent)}</span></>}</dd>
   </dl>}
   {notes&&<small>{notes}</small>}
  </div>
  <div className="file-actions">
   {queued&&onPriority&&<button type="button" className="priority-button" aria-label={priorityLabel} title={priorityLabel}
    onClick={()=>onPriority(job.id,highPriority?'normal':'high')}>
    <svg viewBox="0 0 24 24" aria-hidden="true">
     <path d={highPriority?'M12 3v18m-8-8 8 8 8-8':'M12 21V3m-8 8 8-8 8 8'}/>
    </svg>
   </button>}
   {(canResume||(!active&&!running&&!queued&&(job.stage==='waiting'||retry)))&&<button
    className={countdown?'start resume-countdown':'start'}
    title={countdown?'Автопродолжение через 10 секунд. Нажмите, чтобы начать сразу.':undefined}
    onClick={()=>onStart(job.id)}>{canResume?'Продолжить':pendingSpeakers?'Разделить говорящих':job.asrComplete?'Повторить спикеров':gaps?'Повторить пропуски':job.nextWindow>0||job.asrQueue?'Продолжить':'Начать'}</button>}
   <span className="download-label">Скачать</span>
   <button disabled={!hasText} aria-label="Скачать TXT" title="Скачать TXT" onClick={()=>onExport(job.id,'plain')}><ExportIcon variant="plain"/></button>
   <button disabled={!hasText} aria-label="TXT + time" title="TXT с отметками времени" onClick={()=>onExport(job.id,'time')}><ExportIcon variant="time"/></button>
   <button disabled={!hasSpeakers} aria-label="TXT + time + speaker" title="TXT с отметками времени и говорящими" onClick={()=>onExport(job.id,'speakers')}><ExportIcon variant="speakers"/>{hasSpeakers&&job.stage!=='done'?' *':''}</button>
   <button type="button" className="trash-button" onClick={()=>onTrash(job.id)} aria-label={trashLabel} title={trashLabel}><span className={active||queued?'stop-icon':'trash-icon'} aria-hidden="true"/></button>
  </div>
  {job.volatileSegments&&<small className="diagnostics" role="alert">Текст последнего окна не сохранён в браузере. Скачайте TXT до закрытия вкладки.</small>}
  {job.error&&<p className="row-error" role="alert">{job.error}</p>}
 </article>;
});
