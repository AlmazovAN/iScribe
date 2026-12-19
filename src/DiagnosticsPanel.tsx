import {expectedWindows} from './jobDiagnostics';
import type {Job} from './jobs';
import {qualitySummary} from './ml/asrQuality';
import {validateAlignmentCheckpoint} from './ml/forcedAlignment';
import {wordSpeakerSummary} from './ml/speakers';
import {finalQualitySummary} from './finalQuality';
import {pipelineObservationReport} from './pipelineObservability';
import {useMemo} from 'react';
import {readClusteringObservation} from './ml/clusteringBackend';

export function DiagnosticsPanel({job,logging,ready,canDownload,onToggle,onLog,onAlignment}:{
 job:Job|undefined;logging:boolean;ready:boolean;canDownload:boolean;onToggle:(enabled:boolean)=>void;onLog:()=>void;onAlignment?:(id:string)=>void;
}){
 const observations=useMemo(()=>pipelineObservationReport(job?.pipelineObservations),[job?.pipelineObservations]);
 const clustering=readClusteringObservation(job?.benchmark?.speakerPerformance?.lastPass?.clustering);
 const total=expectedWindows(job?.duration,job?.windowPlan);
 const current=job&&total!==null?Math.min(total,Math.max(1,job.nextWindow+1)):null;
 const quality=qualitySummary(job?.asrQuality),wordSpeakers=wordSpeakerSummary(job?.wordSpeakerStats),final=finalQualitySummary(job?.finalQuality);
 return <section className="panel diagnostics-panel" aria-label="Диагностика">
  <h2>Диагностика</h2>
  <label className="diagnostics-toggle" title={logging?"Приостановить логирование":"Включить логирование"}>
   <input type="checkbox" role="switch" aria-label="Логирование" checked={logging} disabled={!ready} onChange={event=>onToggle(event.currentTarget.checked)}/>
   <span aria-hidden="true"/>
  </label>
  {!logging&&<span role="status" className="diagnostics-paused">Логирование выключено</span>}
  {logging&&<>
  <span className="diagnostics-window" aria-live="polite">Номер окна: {current??'—'} из {total??'—'}</span>
  {quality&&<span className="diagnostics-window" title={'Повторы: '+quality.repeatWindows+'; текст при почти нулевом сигнале: '+quality.silentTextWindows+'; таймкоды: '+quality.timestampWindows}>Контроль ASR: {quality.warningWindows} из {quality.examinedWindows} окон с предупреждениями</span>}
  {job&&validateAlignmentCheckpoint(job.alignmentCheckpoint)&&<><span className="diagnostics-window">Alignment: {job.alignmentCheckpoint.alignedSegments} из {job.alignmentCheckpoint.segmentCount} сегментов</span>{onAlignment&&<button type="button" title="Локальный файл содержит текст записи" onClick={()=>onAlignment(job.id)}>JSON слов</button>}</>}
  {clustering&&<span className="diagnostics-window" title="Время только кластеризации; для Rust включает подготовку WASM и копирование векторов">Кластеризация: {clustering.actual.toUpperCase()}{clustering.fallback?' (резерв вместо RUST)':''} · {clustering.embeddings} векторов · {clustering.jsMs!==null?'JS '+clustering.jsMs.toFixed(1)+' мс':''}{clustering.jsMs!==null&&clustering.rustMs!==null?' / ':''}{clustering.rustMs!==null?'RUST '+clustering.rustMs.toFixed(1)+' мс':''}</span>}
  {wordSpeakers&&<span className="diagnostics-window" title={'Неоднозначные: '+wordSpeakers.ambiguousWords+'; слабое покрытие: '+wordSpeakers.weakWords+'; без покрытия: '+wordSpeakers.uncoveredWords}>Speakers (слова): {wordSpeakers.labeledWords} из {wordSpeakers.alignedWords}</span>}
  {final&&<span className="diagnostics-window" title={'Проверенные окна ASR: '+final.asrExaminedWindows+'; предупреждения: '+final.issues.join(', ')}>Итоговый контроль: {final.status==='verified'?'пройден':final.status==='warnings'?'с замечаниями':'не пройден'} · {final.committedWindows}/{final.expectedWindows} окон</span>}
  {observations&&<details className="pipeline-observability">
   <summary>Этапы и ресурсы</summary>
   <span className="diagnostics-window">Последний этап: {observations.lastStage??'—'} · {observations.lastOutcome??'—'}</span>
   <table><thead><tr><th>Этап</th><th>Время, с</th><th>Запуски</th><th>Отказы</th></tr></thead><tbody>
    {observations.stages.filter(s=>s.starts||Object.values(s.outcomes).some(Boolean)).map(s=><tr key={s.stage}><td>{s.stage}</td><td>{s.totalMs===null?'—':(s.totalMs/1000).toFixed(2)}</td><td>{s.starts}</td><td>{s.outcomes.failed}</td></tr>)}
   </tbody></table>
   <span className="diagnostics-window">Повторных резервирований: {Object.values(observations.recovery).reduce((n,r)=>n+r.retryReserved,0)} · повторное использование: {Object.values(observations.artifacts).reduce((n,a)=>n+a.reused,0)}</span>
   <span className="diagnostics-window">Попытки ASR (backend движка): WebGPU {observations.asrAttemptsByInitializedBackend.webgpu} · WASM {observations.asrAttemptsByInitializedBackend.wasm} · WebNN {observations.asrAttemptsByInitializedBackend.webnn} · неизвестно {observations.asrAttemptsByInitializedBackend.unknown}</span>
   {observations.lastStageFailure&&<span className="diagnostics-window">Последний отказ этапа: {observations.lastStageFailure.stage} · {observations.lastStageFailure.kind}</span>}
   <span className="diagnostics-window">JS heap: {job?.benchmark?.mainThreadHeapPeakBytes!==undefined?(job.benchmark.mainThreadHeapPeakBytes/1048576).toFixed(1)+' МБ (выборочный максимум)':'нет измерения'} · CPU/GPU загрузка и VRAM: недоступно</span>
  </details>}
  </>}
  <button type="button" className="diagnostics-download" disabled={!canDownload} onClick={onLog}>Скачать JSON</button>
 </section>;
}
