import {memo,useMemo} from 'react';
import type {Job} from './jobs';
import type {ActiveWindows,SpeakerOverlapProgress} from './jobRunner';
import {isRunning,audioWindows} from './jobs';
import {checkpointProgress} from './recognitionProgress';
import {validateSpeechPlan} from './speechSegmentation';
import {formatTime} from './formatTranscript';
import {queuePriority,type QueuePriority} from './queueManager';
export const JobRow=memo(function JobRow({job,rowNumber,activeWindows,active,speakerOverlap,onStart,onExport,onTrash,queuePosition,onPriority}:{job:Job;rowNumber?:number;activeWindows?:ActiveWindows;active:boolean;speakerOverlap?:SpeakerOverlapProgress;onStart:(id:string)=>void;onExport:(id:string,variant:'plain'|'time'|'speakers')=>void;onTrash:(id:string)=>void;queuePosition?:number;onPriority?:(id:string,priority:QueuePriority)=>void}){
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
 const currentWindows=[activeWindows?.wasm&&'WASM – '+activeWindows.wasm,activeWindows?.webgpu&&'WebGPU – '+activeWindows.webgpu].filter(Boolean).join(' · ');
 const timeline=(seconds:number)=>progress
  ?`${formatTime(seconds)} / ${formatTime(progress.totalSeconds)}`:'—';
 const timeCodeEnd=Math.min(progress?.seconds??0,lastTextEnd);
 const savedTimeCodes=job.segments.length;
 const timeCodesComplete=job.asrComplete||Boolean(progress&&progress.completedWindows===progress.totalWindows);
 const totalTimeCodes=timeCodesComplete?savedTimeCodes
  :savedTimeCodes>0&&progress&&progress.seconds>0?Math.ceil(savedTimeCodes*progress.totalSeconds/progress.seconds):'—';
 const timeCodePercent=typeof totalTimeCodes==='number'&&totalTimeCodes>0?100*savedTimeCodes/totalTimeCodes:null;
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
 const deferred=overlap?.reason??(job.asrQueue?'восстановление Whisper':overlap?.state==='fallback'?'сбой Speakers':null);
 const speakerStatus=!job.params.diarize?'Отключено':overlap?.state==='running'?(job.asrComplete?'CPU · ':'Параллельно · CPU · ')+percentText(speakerPercent):overlap?.state==='ready'?'Готово · 100%':!job.asrComplete?(deferred?'После распознавания · '+deferred:active&&job.nextWindow===0?'Ожидание первого окна':'После распознавания'):null;
 const detail=job.stage==='recognizing'?(job.error?'Восстановление Worker · повтор окна':overlap?.state==='running'?'Whisper + Speakers параллельно':overlap?.state==='ready'?'Speakers готов · ожидание текста':null):
  queued&&job.status==='В очереди'?null:job.status;
 const trashLabel=(queuePosition!==undefined||active?'Убрать из очереди':'Удалить запись')+' · '+job.name;
 return <article className={'file-row '+(active?'active':'')} aria-label={job.name}>
  <div className="file-info"><span className="file-icon" aria-hidden="true">≋</span><div>
   <div className="file-queue-status">
    <span className="file-queue-number" aria-label={'Номер записи: '+(rowNumber??queuePosition??1)}>{rowNumber??queuePosition??1}</span>
    <strong>{status} · {job.params.language} ·</strong>
    <span className="file-model">{job.params.model.replace('whisper-','Whisper ')}</span>
    {backend&&<span className="file-model file-backend">{backend}</span>}
    {queuePosition!==undefined&&job.queuePriority==='high'&&<small>Высокий приоритет</small>}
   </div>
   {job.asrQueue&&<span className="file-state-detail" role="status">Готово окон {job.nextWindow+ready} из {windows.length} · пропусков {gaps}</span>}
   {detail&&status!==detail&&<span className="file-state-detail" role="status" aria-live="polite">{detail}</span>}
   <span className="file-title" title={job.name}>{job.name}</span><small>{validDuration?`${Math.floor(duration/60)} мин ${Math.floor(duration%60)} с`:'Длительность уточняется'} · {(job.size/1024/1024).toLocaleString('ru-RU',{maximumFractionDigits:1})} МБ · потоковый режим</small></div></div>
  <div className="file-state">
   {hasMeter&&<dl className="file-progress-metrics">
    <dt>Whisper:</dt><dd title="Непрерывная часть текста от начала записи">{progress?`${progress.completedWindows}/${progress.totalWindows} (${timeline(progress.seconds)})`:'—'} <span className="metric-percent">{percentText(progress?.percent??null)}</span></dd>
    {job.stage==='recognizing'&&<><dt>Окно:</dt><dd>{currentWindows||'—'}</dd></>}
    <dt>Time codes:</dt><dd title={timeCodesTitle}>{savedTimeCodes}/{totalTimeCodes} ({timeline(timeCodeEnd)}) <span className="metric-percent">{percentText(timeCodePercent)}</span></dd>
    <dt>Speakers:</dt><dd title="Число кластеров говорящих после завершения диаризации; до результата неизвестно. Время и процент во время работы — оценка по прогрессу стадий, не измеренная длительность обработанного аудио.">{speakerStatus??<>{speakerCount} ({speakerTime===null?'—':((job.stage==='speakers'||overlap?.state==='running')&&speakerPercent!==null&&speakerPercent>0&&speakerPercent<100?'≈ ':'')+timeline(speakerTime)}) <span className="metric-percent">{percentText(speakerPercent)}</span></>}</dd>
   </dl>}
   {notes&&<small>{notes}</small>}
  </div>
  <div className="file-actions">
   {queued&&onPriority&&<button type="button" className="secondary" aria-pressed={job.queuePriority==='high'} title="Изменить приоритет ожидающей записи" onClick={()=>onPriority(job.id,queuePriority(job.queuePriority)==='high'?'normal':'high')}>{job.queuePriority==='high'?'Обычный приоритет':'Повысить приоритет'}</button>}
   {(!active&&!running&&(!queued||job.stage==='interrupted')&&(job.stage==='waiting'||retry))&&<button className="start" onClick={()=>onStart(job.id)}>{pendingSpeakers?'Разделить говорящих':job.asrComplete?'Повторить спикеров':gaps?'Повторить пропуски':job.nextWindow>0||job.asrQueue?'Продолжить':'Начать'}</button>}
   <button disabled={!hasText} onClick={()=>onExport(job.id,'plain')}>Скачать TXT</button>
   <button disabled={!hasText} onClick={()=>onExport(job.id,'time')}>TXT + time</button>
   <button disabled={!hasSpeakers} onClick={()=>onExport(job.id,'speakers')}>TXT + time + speaker{job.speakerSegments&&job.stage!=='done'?' *':''}</button>
   <button type="button" className="trash-button" onClick={()=>onTrash(job.id)} aria-label={trashLabel} title={trashLabel}><span className="trash-icon" aria-hidden="true"/></button>
  </div>
  {job.volatileSegments&&<small className="diagnostics" role="alert">Текст последнего окна не сохранён в браузере. Скачайте TXT до закрытия вкладки.</small>}
  {job.error&&<p className="row-error" role="alert">{job.error}</p>}
 </article>;
});
