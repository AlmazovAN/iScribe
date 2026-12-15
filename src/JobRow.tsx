import {memo,useMemo} from 'react';
import type {Job} from './jobs';
import type {SpeakerOverlapProgress} from './jobRunner';
import {usesStreamedAudio} from './audio';
import {isRunning,audioWindows} from './jobs';
import {checkpointProgress} from './recognitionProgress';
import {validateSpeechPlan} from './speechSegmentation';
import {formatTime} from './formatTranscript';
import {queuePriority,type QueuePriority} from './queueManager';
export const JobRow=memo(function JobRow({job,active,speakerOverlap,onStart,onExport,onTrash,onPreview,queuePosition,onPriority}:{job:Job;active:boolean;speakerOverlap?:SpeakerOverlapProgress;onStart:(id:string)=>void;onExport:(id:string,variant:'plain'|'time'|'speakers')=>void;onTrash:(id:string)=>void;onPreview:(id:string)=>void;queuePosition?:number;onPriority?:(id:string,priority:QueuePriority)=>void}){
 const queued=queuePosition!==undefined&&!active,running=isRunning(job.stage);
 const textSegments=job.volatileSegments??job.segments;
 const hasText=useMemo(()=>textSegments.some(s=>s.text.trim()),[textSegments]);
 const hasSpeakers=useMemo(()=>Boolean(job.speakerSegments?.some(s=>s.text.trim())),[job.speakerSegments]);
 const lastTextEnd=useMemo(()=>job.segments.reduce((end,segment)=>Number.isFinite(segment.end)?Math.max(end,segment.end):end,0),[job.segments]);
 const streamed=usesStreamedAudio(job.size);
 const duration=job.duration,validDuration=typeof duration==='number'&&Number.isFinite(duration)&&duration>0&&(streamed||duration<=3600);
 const samples=validDuration?Math.round(duration*16000):0;
 const windows=useMemo(()=>job.windowPlan!==undefined
  ?(validateSpeechPlan(job.windowPlan,samples)?job.windowPlan.windows:[])
  :Number.isSafeInteger(samples)&&(!streamed||Math.ceil(samples/(25*16000))<=job.size)?audioWindows(samples,streamed):[],[samples,streamed,job.size,job.windowPlan]);
 const progress=windows.length&&Number.isInteger(job.nextWindow)&&job.nextWindow>=0&&job.nextWindow<=windows.length?checkpointProgress(windows,job.nextWindow):null;
 const retry=job.stage==='partial'||job.stage==='error'||job.stage==='interrupted'||job.stage==='cancelled';
 const status=
  active&&queuePosition!==undefined&&job.stage!=='recognizing'&&!job.asrComplete?'Ожидание окружения':
  active&&(job.stage==='recognizing'||job.stage==='speakers')?'Распознавание':
  queued?'Ожидание очереди':
  job.asrComplete?'Распознано':
  job.stage==='waiting'?'Ожидание запуска':job.status;
 const hasMeter=running||queued||job.nextWindow>0;
 const currentWindow=progress&&job.stage==='recognizing'
  ?Math.min(progress.completedWindows+1,progress.totalWindows):progress?.completedWindows;
 const timeline=(seconds:number)=>progress
  ?`${formatTime(seconds)} / ${formatTime(progress.totalSeconds)}`:'—';
 const timeCodeEnd=Math.min(progress?.seconds??0,lastTextEnd);
 const savedTimeCodes=job.segments.length;
 const timeCodesComplete=job.asrComplete||Boolean(progress&&progress.completedWindows===progress.totalWindows);
 const totalTimeCodes=timeCodesComplete?savedTimeCodes
  :savedTimeCodes>0&&progress&&progress.seconds>0?Math.ceil(savedTimeCodes*progress.totalSeconds/progress.seconds):'—';
 const timeCodesTitle=timeCodesComplete?'Итоговое число сохранённых фрагментов и последняя временная метка'
  :totalTimeCodes==='—'?'Общее число фрагментов пока неизвестно'
  :'Общее число фрагментов оценено по уже сохранённой части записи';
 const overlap=active?speakerOverlap:undefined;
 const speakerPercent=overlap?.state==='running'?overlap.percent:overlap?.state==='ready'?100:job.stage==='speakers'?(job.percent===null?null:Math.max(0,Math.min(job.percent,100))):job.speakerSegments?100:0;
 const speakerTime=progress&&speakerPercent!==null?progress.totalSeconds*speakerPercent/100:null;
 const detectedSpeakerCount=job.diagnostics?.speakerCount;
 const speakerCount=job.stage!=='speakers'&&job.speakerSegments&&typeof detectedSpeakerCount==='number'&&Number.isSafeInteger(detectedSpeakerCount)&&detectedSpeakerCount>=0?detectedSpeakerCount:'—';
 const percentText=(value:number|null)=>value===null||!Number.isFinite(value)?'—':Math.max(0,Math.min(100,value)).toLocaleString('ru-RU',{maximumFractionDigits:1})+'%';
 const speakerStatus=!job.params.diarize?'Отключено':streamed?'Недоступно в потоковом режиме':null;
 const detail=job.stage==='recognizing'?(job.error?'Восстановление Worker · повтор окна':overlap?.state==='running'?'Whisper + Speakers параллельно':overlap?.state==='ready'?'Speakers готов · ожидание текста':overlap?.state==='fallback'?'Speakers · последовательный резерв':null):
  queued&&job.status==='В очереди'?null:job.status;
 const trashLabel=(queuePosition!==undefined||active?'Убрать из очереди':'Удалить запись')+' · '+job.name;
 return <article className={'file-row '+(active?'active':'')} aria-label={job.name}>
  <div className="file-info"><span className="file-icon" aria-hidden="true">≋</span><div>
   <div className="file-queue-status">
    {queuePosition!==undefined&&<span className="file-queue-number" aria-label={'Место в очереди: '+queuePosition}>{queuePosition}</span>}
    <strong>{status}</strong>
    <span className="file-model">{job.params.model.replace('whisper-','Whisper ')}</span>
    {queuePosition!==undefined&&job.queuePriority==='high'&&<small>Высокий приоритет</small>}
   </div>
   {detail&&status!==detail&&<span className="file-state-detail" role="status" aria-live="polite">{detail}</span>}
   <button className="file-title" onClick={()=>onPreview(job.id)} title="Выбрать запись для диагностики">{job.name}</button><small>{validDuration?`${Math.floor(duration/60)} мин ${Math.floor(duration%60)} с`:'Длительность уточняется'} · {(job.size/1024/1024).toLocaleString('ru-RU',{maximumFractionDigits:1})} МБ{streamed?' · потоковый режим':''}</small></div></div>
  <div className="file-state">
   {hasMeter&&<dl className="file-progress-metrics">
    <dt>Сохранено:</dt><dd title="Окна Whisper, записанные в контрольную точку">{progress?`${progress.completedWindows}/${progress.totalWindows} (${timeline(progress.seconds)})`:'—'} <span className="metric-percent">{percentText(progress?.percent??null)}</span></dd>
    {progress&&job.stage==='recognizing'&&progress.completedWindows<progress.totalWindows&&<><dt>Окно Whisper:</dt><dd>{currentWindow} / {progress.totalWindows}</dd></>}
    <dt>Time codes:</dt><dd title={timeCodesTitle}>{savedTimeCodes}/{totalTimeCodes} ({timeline(timeCodeEnd)})</dd>
    <dt>Speakers:</dt><dd title="Число кластеров говорящих после завершения диаризации; до результата неизвестно. Время и процент во время работы — оценка по прогрессу стадий, не измеренная длительность обработанного аудио.">{speakerStatus??<>{speakerCount} ({speakerTime===null?'—':((job.stage==='speakers'||overlap?.state==='running')&&speakerPercent!==null&&speakerPercent>0&&speakerPercent<100?'≈ ':'')+timeline(speakerTime)}) <span className="metric-percent">{percentText(speakerPercent)}</span></>}</dd>
   </dl>}
   <small>{job.params.language}{job.backend?' · '+job.backend:''}{job.decoderIdentity?' · '+(job.decoderIdentity.kind==='ffmpeg'?'FFmpeg':job.decoderIdentity.route==='windowed'?'MediaBunny':'Web Audio'):''}{job.fullFrameRecoveryExpectedSamples!==undefined?' · восстановление кадров':''}{job.windowPlan?' · адаптивные окна':''}{!job.asrComplete&&hasText?' · промежуточный текст':''}</small>
  </div>
  <div className="file-actions">
   {queued&&onPriority&&<button type="button" className="secondary" aria-pressed={job.queuePriority==='high'} title="Изменить приоритет ожидающей записи" onClick={()=>onPriority(job.id,queuePriority(job.queuePriority)==='high'?'normal':'high')}>{job.queuePriority==='high'?'Обычный приоритет':'Повысить приоритет'}</button>}
   {(!active&&!running&&(!queued||job.stage==='interrupted')&&(job.stage==='waiting'||retry))&&<button className="start" onClick={()=>onStart(job.id)}>{job.asrComplete?'Повторить спикеров':job.nextWindow>0?'Продолжить':'Начать'}</button>}
   <button disabled={!hasText} onClick={()=>onExport(job.id,'plain')}>Скачать TXT</button>
   <button disabled={!hasText} onClick={()=>onExport(job.id,'time')}>TXT + time</button>
   <button disabled={!hasSpeakers} onClick={()=>onExport(job.id,'speakers')}>TXT + time + speaker{job.speakerSegments&&job.stage!=='done'?' *':''}</button>
   <button type="button" className="trash-button" onClick={()=>onTrash(job.id)} aria-label={trashLabel} title={trashLabel}><span className="trash-icon" aria-hidden="true"/></button>
  </div>
  {job.volatileSegments&&<small className="diagnostics" role="alert">Текст последнего окна не сохранён в браузере. Скачайте TXT до закрытия вкладки.</small>}
  {job.error&&<p className="row-error" role="alert">{job.error}</p>}
 </article>;
});
