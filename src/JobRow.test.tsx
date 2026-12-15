import {renderToStaticMarkup} from 'react-dom/server';
import {expect,it} from 'vitest';
import {JobRow} from './JobRow';
import {DiagnosticsPanel} from './DiagnosticsPanel';
import type {Job} from './jobs';
import {createJob} from './jobs';
const diagnostics=(job:Job)=>renderToStaticMarkup(<DiagnosticsPanel job={job} jobs={[job]} onSelect={()=>{}} onLog={()=>{}}/>);
it('keeps both text exports enabled while speaker processing is running',()=>{
 const job={...createJob(new File(['a'],'meeting.wav'),{model:'whisper-small',language:'ru',diarize:true}),stage:'speakers' as const,asrComplete:true,duration:60,nextWindow:3,percent:50,segments:[{start:0,end:1,text:'Готовый текст'}]};
 const html=renderToStaticMarkup(<JobRow job={job} active onStart={()=>{}} onExport={()=>{}} onTrash={()=>{}} onPreview={()=>{}}/>);
 expect(html).toContain('— (≈ 00:30 / 01:00)');
 expect(html).toContain('1/1 (00:01 / 01:00)');
 expect(html).not.toContain('<progress');expect(html).not.toContain('file-progress-track');
 expect(html).toContain('Сохранено:');expect(html).not.toContain('Encoder:');expect(html).toContain('50%');
 expect(html.indexOf('file-queue-status')).toBeLessThan(html.indexOf('file-title'));
 expect(html).toContain('>Скачать TXT</button>');expect(html).toContain('>TXT + time</button>');expect(html).toContain('<button disabled="">TXT + time + speaker');
 expect(html).not.toContain('<button disabled="">Скачать TXT');expect(html).not.toContain('<button disabled="">TXT + time</button>');
});

it('shows committed progress after interruption and flags transient unsaved text',()=>{
 const j=createJob(new File(['audio'],'long.mp3'),{model:'whisper-small',language:'ru',diarize:false});
 const html=renderToStaticMarkup(<JobRow job={{...j,duration:871,stage:'interrupted',nextWindow:2,segments:[{start:3,end:4,text:'saved'}],volatileSegments:[{start:3,end:4,text:'saved'},{start:55,end:56,text:'unsaved'}]}} active={false} onStart={()=>{}} onExport={()=>{}} onTrash={()=>{}} onPreview={()=>{}}/>);
 expect(html).toContain('00:55 / 14:31');
 expect(html).toContain('2/35 (00:55 / 14:31)');
 expect(html).toContain('не сохранён в браузере');
});

it('shows only one compact diagnostics action and the current window',()=>{
 const j=createJob(new File(['a'],'meeting.wav'),{model:'whisper-small',language:'ru',diarize:false});
 const html=diagnostics({...j,stage:'recognizing',duration:738,nextWindow:1});
 expect(html).toContain('Логирование JSON');expect(html).toContain('Номер окна: 2 из 30');
 expect(html).not.toContain('<details');expect(html).not.toContain('Проверить аудио');
 expect(html.match(/<button/g)).toHaveLength(1);
});

it('does not create an unsafe window plan when metadata claims more than one hour',()=>{
 const j=createJob(new File(['a'],'too-long.mp3'),{model:'whisper-small',language:'ru',diarize:false});
 const job={...j,duration:Infinity};
 const html=renderToStaticMarkup(<JobRow job={job} active={false} onStart={()=>{}} onExport={()=>{}} onTrash={()=>{}} onPreview={()=>{}}/>);
 expect(html).toContain('Длительность уточняется');
});

it('shows a time-code estimate based on committed recording duration',()=>{
 const j=createJob(new File(['a'],'meeting.wav'),{model:'whisper-small',language:'ru',diarize:true});
 const html=renderToStaticMarkup(<JobRow job={{...j,duration:60,stage:'recognizing',nextWindow:1,segments:[{start:0,end:10,text:'saved'}]}} active queuePosition={1} onStart={()=>{}} onExport={()=>{}} onTrash={()=>{}} onPreview={()=>{}}/>);
 expect(html).toContain('1/3 (00:30 / 01:00)');expect(html).toContain('Окно Whisper:</dt><dd>2 / 3');expect(html).toContain('1/2 (00:10 / 01:00)');expect(html).toContain('Общее число фрагментов оценено');expect(html).toContain('— (00:00 / 01:00)');expect(html).not.toContain('<progress');
 const pending=renderToStaticMarkup(<JobRow job={{...j,duration:60,stage:'recognizing'}} active onStart={()=>{}} onExport={()=>{}} onTrash={()=>{}} onPreview={()=>{}}/>);
 expect(pending).toContain('0/— (00:00 / 01:00)');
});

it('shows the detected speaker cluster count only after diarization returns',()=>{
 const j=createJob(new File(['a'],'meeting.wav'),{model:'whisper-small',language:'ru',diarize:true});
 const speakerSegments=[{start:0,end:10,text:'saved',speaker:'SPEAKER_00'}];
 const job={...j,duration:60,stage:'partial' as const,asrComplete:true,nextWindow:3,speakerSegments,diagnostics:{turns:59,unlabeled:4,segments:225,zeroDuration:0,speakerCount:12}};
 const render=(value:Job)=>renderToStaticMarkup(<JobRow job={value} active={false} onStart={()=>{}} onExport={()=>{}} onTrash={()=>{}} onPreview={()=>{}}/>);
 expect(render(job)).toContain('12 (01:00 / 01:00)');
 expect(render({...job,stage:'speakers',percent:38})).toContain('— (≈ 00:22 / 01:00)');
 expect(render({...job,diagnostics:undefined})).toContain('— (01:00 / 01:00)');
});
