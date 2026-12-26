import {renderToStaticMarkup} from 'react-dom/server';
import {expect,it} from 'vitest';
import {JobRow} from './JobRow';
import {DiagnosticsPanel} from './DiagnosticsPanel';
import type {Job} from './jobs';
import {createJob} from './jobs';
const diagnostics=()=>renderToStaticMarkup(<DiagnosticsPanel logging ready canDownload onToggle={()=>{}} onLog={()=>{}}/>);
it('keeps both text exports enabled while speaker processing is running',()=>{
 const job={...createJob(new File(['a'],'meeting.wav'),{model:'whisper-small',language:'ru',diarize:true}),stage:'speakers' as const,asrComplete:true,duration:60,nextWindow:3,percent:50,segments:[{start:0,end:1,text:'Готовый текст'}]};
 const html=renderToStaticMarkup(<JobRow job={job} active onStart={()=>{}} onExport={()=>{}} onTrash={()=>{}}/>);
 expect(html).toContain('— (≈ 00:30 / 01:00)');
 expect(html).toContain('1/1 (00:01 / 01:00)');
 expect(html).not.toContain('<progress');expect(html).not.toContain('file-progress-track');
 expect(html).toContain('Whisper:');expect(html).not.toContain('Encoder:');expect(html).toContain('50%');
 expect(html.indexOf('file-queue-status')).toBeLessThan(html.indexOf('file-title'));
 expect(html).toContain('<button aria-label="Скачать TXT"');
 expect(html).toContain('<button aria-label="TXT + time"');
 expect(html).toContain('<button disabled="" aria-label="TXT + time + speaker"');
 expect(html).toContain('stop-icon');
});

it('shows committed progress after interruption and flags transient unsaved text',()=>{
 const j=createJob(new File(['audio'],'long.mp3'),{model:'whisper-small',language:'ru',diarize:false});
 const html=renderToStaticMarkup(<JobRow job={{...j,duration:871,stage:'interrupted',nextWindow:2,segments:[{start:3,end:4,text:'saved'}],volatileSegments:[{start:3,end:4,text:'saved'},{start:55,end:56,text:'unsaved'}]}} active={false} onStart={()=>{}} onExport={()=>{}} onTrash={()=>{}}/>);
 expect(html).toContain('00:55 / 14:31');
 expect(html).toContain('2/35 (00:55 / 14:31)');
 expect(html).toContain('не сохранён в браузере');
});

it('keeps logging and export inside a compact dialog',()=>{
 const html=diagnostics();
 expect(html).toContain('<dialog');
 expect(html).toContain('Скачать JSON');expect(html).not.toContain('Номер окна');
 expect(html).not.toContain('<select');expect(html).toContain('role="switch"');expect(html).not.toContain('<details');expect(html).not.toContain('Проверить аудио');
 expect(html).toContain('aria-haspopup="dialog"');
});

it('does not create an unsafe window plan when metadata claims more than one hour',()=>{
 const j=createJob(new File(['a'],'too-long.mp3'),{model:'whisper-small',language:'ru',diarize:false});
 const job={...j,duration:Infinity};
 const html=renderToStaticMarkup(<JobRow job={job} active={false} onStart={()=>{}} onExport={()=>{}} onTrash={()=>{}}/>);
 expect(html).toContain('Длительность уточняется');
});

it('shows a time-code estimate based on committed recording duration',()=>{
 const j=createJob(new File(['a'],'meeting.wav'),{model:'whisper-small',language:'ru',diarize:true});
 const html=renderToStaticMarkup(<JobRow job={{...j,duration:60,stage:'recognizing',nextWindow:1,segments:[{start:0,end:10,text:'saved'}]}} active queuePosition={1} onStart={()=>{}} onExport={()=>{}} onTrash={()=>{}}/>);
 expect(html).toContain('1/3 (00:30 / 01:00)');expect(html).toContain('1/2 (00:10 / 01:00) <span class="metric-percent">50%</span>');expect(html).toContain('Общее число фрагментов оценено');expect(html).toContain('ожидание');expect(html).not.toContain('<progress');
 const concurrent=renderToStaticMarkup(<JobRow job={{...j,duration:60,stage:'recognizing',nextWindow:1}} active speakerOverlap={{state:'running',percent:25}} onStart={()=>{}} onExport={()=>{}} onTrash={()=>{}}/>);
 expect(concurrent).toContain('Параллельно · CPU · 25%');expect(concurrent).not.toContain('ожидание');
 const pending=renderToStaticMarkup(<JobRow job={{...j,duration:60,stage:'recognizing'}} active onStart={()=>{}} onExport={()=>{}} onTrash={()=>{}}/>);
 expect(pending).toContain('0/— (00:00 / 01:00)');
 expect(pending).not.toContain('<dt>Окно:');
 expect(pending.match(/<dt>/g)).toHaveLength(3);
});

it('shows the detected speaker cluster count only after diarization returns',()=>{
 const j=createJob(new File(['a'],'meeting.wav'),{model:'whisper-small',language:'ru',diarize:true});
 const speakerSegments=[{start:0,end:10,text:'saved',speaker:'SPEAKER_00'}];
 const job={...j,duration:60,stage:'partial' as const,asrComplete:true,nextWindow:3,speakerSegments,diagnostics:{turns:59,unlabeled:4,segments:225,zeroDuration:0,speakerCount:12}};
 const render=(value:Job)=>renderToStaticMarkup(<JobRow job={value} active={false} onStart={()=>{}} onExport={()=>{}} onTrash={()=>{}}/>);
 expect(render(job)).toContain('12 (01:00 / 01:00)');
 expect(render({...job,stage:'speakers',percent:38})).toContain('— (≈ 00:22 / 01:00)');
 expect(render({...job,diagnostics:undefined})).toContain('— (01:00 / 01:00)');
});

it('offers a speaker-only pass for old completed streams and shows when streaming speakers start',()=>{
 const j={...createJob(new File(['a'],'long.mp3'),{model:'whisper-small',language:'ru',diarize:true}),size:160000000,nextWindow:1,duration:3997};
 const render=(job:Job)=>renderToStaticMarkup(<JobRow job={job} active={false} onStart={()=>{}} onExport={()=>{}} onTrash={()=>{}}/>);
 expect(render({...j,stage:'recognizing'})).toContain('ожидание');
 expect(render({...j,stage:'done',asrComplete:true})).toContain('Разделить говорящих');
 expect(render({...j,stage:'done',asrComplete:true,params:{...j.params,diarize:false}})).not.toContain('Разделить говорящих');
});

it('shows completed time codes despite trailing silence and keeps the backend by the model',()=>{
 const j=createJob(new File(['fixture'],'meeting.mp3'),{model:'whisper-base',language:'ru',diarize:true});
 const segments=Array.from({length:941},(_,i)=>({start:i*4,end:i===940?3928:i*4+1,text:'sample'}));
 const html=renderToStaticMarkup(<JobRow rowNumber={4} job={{...j,size:150000000,stage:'done',duration:3996,nextWindow:160,asrComplete:true,backend:'webgpu',segments}} active={false} onStart={()=>{}} onExport={()=>{}} onTrash={()=>{}}/>);
 expect(html).toContain('941/941 (01:05:28 / 01:06:36) <span class="metric-percent">100%</span>');
 expect(html).toContain('class="file-icon file-recognized"');
 expect(html).toContain('Номер записи: 4');
 expect(html).toContain('Распознано · ru ·');
 expect(html).toContain('Whisper base</span><span class="file-model file-backend">WebGPU</span>');
 expect(html).not.toContain('Сохранено:');
});

it('keeps Whisper during recovery without window numbers',()=>{
 const j=createJob(new File(['fixture'],'meeting.mp3'),{model:'whisper-small',language:'ru',diarize:true});
 const job:Job={...j,stage:'recognizing',duration:3996,size:150000000,nextWindow:1,backend:'webgpu',segments:[{start:0,end:29,text:'text'}],asrQueue:{1:{start:400000,end:880000,attempts:2}}};
 const html=renderToStaticMarkup(<JobRow job={job} active speakerOverlap={{state:'fallback',percent:null,reason:'восстановление Whisper'}} onStart={()=>{}} onExport={()=>{}} onTrash={()=>{}}/>);
 expect(html).toContain('Whisper:</dt>');
 expect(html).not.toContain('Окно:');
 expect(html).toContain('ожидание · восстановление');
 expect(html).not.toContain('Без пропусков');
 expect(html).not.toContain('промежуточный текст');
});

it('distinguishes active GigaAM windows from committed progress',()=>{
 const job={...createJob(new File(['a'],'meeting.wav'),{model:'gigaam-v4-rnnt',language:'ru',diarize:false}),stage:'recognizing' as const,duration:5959,size:150000000,nextWindow:48};
 const html=renderToStaticMarkup(<JobRow job={job} active activeWindows={{wasm:49,webgpu:50,wasm2:51}} onStart={()=>{}} onExport={()=>{}} onTrash={()=>{}}/>);
 expect(html).toContain('<dt>Окна:</dt><dd class="active-windows">WASM 49 · WASM 51 · WebGPU 50</dd>');
 expect(html).not.toContain('file-backend');
 expect(html.indexOf('GigaAM:</dt>')).toBeLessThan(html.indexOf('Окна:</dt>'));
 expect(html.indexOf('Окна:</dt>')).toBeLessThan(html.indexOf('Time codes:</dt>'));
 expect(html).toContain('48/239');
});

it('keeps the window line between dispatches and distinguishes normal work from retries',()=>{
 const j=createJob(new File(['fixture'],'meeting.wav'),{model:'gigaam-v4-rnnt',language:'ru',diarize:true});
 const render=(attempts:number,wasm?:number)=>renderToStaticMarkup(<JobRow active job={{...j,stage:'recognizing',duration:60,backend:'webgpu',asrQueue:{0:{start:0,end:480000,attempts}}}} activeWindows={{wasm}} onStart={()=>{}} onExport={()=>{}} onTrash={()=>{}}/>);
 const idle=render(1);
 expect(idle).toContain('class="active-windows">—</dd>');
 expect(idle).toContain('>ожидание</dd>');
 expect(idle).not.toContain('восстановление');
 expect(render(1,1)).toContain('class="active-windows">WASM 1</dd>');
 expect(render(2,1)).toContain('>ожидание · восстановление</dd>');
});

it.each(['waiting','queued','preparing','interrupted','error','speakers','done','partial','cancelled'] as const)('keeps GigaAM windows visible during %s',stage=>{
 const job=createJob(new File(['a'],'meeting.wav'),{model:'gigaam-v4-rnnt',language:'ru',diarize:true});
 const html=renderToStaticMarkup(<JobRow job={{...job,stage}} active={false} activeWindows={{wasm:45}} onStart={()=>{}} onExport={()=>{}} onTrash={()=>{}}/>);
 expect(html).toContain('<dt>Окна:</dt><dd class="active-windows">—</dd>');
});

it('shows actual active windows for GigaAM Multilingual (not committed progress)',()=>{
 const job={...createJob(new File(['a'],'meeting.wav'),{model:'gigaam-multilingual-v2',language:'ru',diarize:false}),stage:'recognizing' as const,duration:60,nextWindow:1};
 const render=(activeWindows?:{wasm?:number;wasm2?:number;webgpu?:number},active=true)=>renderToStaticMarkup(<JobRow job={job} active={active} activeWindows={activeWindows} onStart={()=>{}} onExport={()=>{}} onTrash={()=>{}}/>);
 const running=render({wasm:2});
 expect(running).toContain('<dt>Окна:</dt><dd class="active-windows">WASM 2</dd>');
 expect(running.indexOf('GigaAM:</dt>')).toBeLessThan(running.indexOf('Окна:</dt>'));
 expect(running.indexOf('Окна:</dt>')).toBeLessThan(running.indexOf('Time codes:</dt>'));
 expect(render()).toContain('<dt>Окна:</dt><dd class="active-windows">—</dd>');
 expect(render({wasm:2},false)).toContain('<dt>Окна:</dt><dd class="active-windows">—</dd>');
});

it.each(['waiting','queued','preparing','interrupted','error','speakers','done','partial','cancelled'] as const)('keeps Multilingual windows visible without stale activity during %s',stage=>{
 const job=createJob(new File(['a'],'meeting.wav'),{model:'gigaam-multilingual-v2',language:'ru',diarize:true});
 for(const active of [false,true]){
  const html=renderToStaticMarkup(<JobRow job={{...job,stage}} active={active} activeWindows={{wasm:45}} onStart={()=>{}} onExport={()=>{}} onTrash={()=>{}}/>);
  expect(html).toContain('<dt>Окна:</dt><dd class="active-windows">—</dd>');
 }
});


it('PERF-07.1 lists four independent active windows without claiming two physical GPUs',()=>{
 const job={...createJob(new File(['a'],'meeting.wav'),{model:'gigaam-v4-rnnt',language:'ru',diarize:false}),stage:'recognizing' as const,duration:5959,size:150000000,nextWindow:29};
 const html=renderToStaticMarkup(<JobRow job={job} active activeWindows={{wasm:31,wasm2:30,webgpu:32,webgpu2:33}} onStart={()=>{}} onExport={()=>{}} onTrash={()=>{}}/>);
 expect(html).toContain('<dt>Окна:</dt><dd class="active-windows">WASM 31 · WASM 30 · WebGPU 32 · WebGPU 33</dd>');
});
