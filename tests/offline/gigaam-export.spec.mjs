import {test,expect} from '@playwright/test';
import {resolve} from 'node:path';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';

test('saved GigaAM words are downloaded as phrases without rerunning recognition',async({page})=>{
 await page.goto(pathToFileURL(resolve('dist/iScribe.html')).href);
 await expect(page.getByRole('button',{name:'Выбрать файлы'})).toBeEnabled();
 await page.evaluate(()=>new Promise((ok,fail)=>{
  const req=indexedDB.open('iscribe-jobs-v1');
  req.onerror=()=>fail(req.error);
  req.onsuccess=()=>{
   const db=req.result,id=crypto.randomUUID();
   const tx=db.transaction(['jobs','asr-chunks-v2','speaker-results-v2'],'readwrite');
   const segments=['Уже','готово?','Да,','готово.'].map((text,i)=>({text,start:i*.6,end:i*.6+.4}));
   tx.objectStore('jobs').put({id,name:'fixture.wav',size:1,recordedDate:'2026-01-01',duration:3,
    params:{model:'gigaam-v4-rnnt',language:'ru',diarize:true},stage:'done',status:'Готово',
    percent:100,storageLayout:2,segmentCount:4,asrComplete:true,nextWindow:1,updated:Date.now()});
   tx.objectStore('asr-chunks-v2').put({id,offset:0,segments});
   tx.objectStore('speaker-results-v2').put({id,segments:segments.map((s,i)=>({...s,speaker:i<2?'A':'B'}))});
   tx.oncomplete=()=>{db.close();ok()};
   tx.onabort=()=>fail(tx.error);
  };
 }));
 await page.reload();
 for(const [label,expected] of [
  ['Скачать TXT','Уже готово?\r\nДа, готово.'],
  ['TXT + time','[00:00] Уже готово?\r\n[00:01] Да, готово.'],
  ['TXT + time + speaker','[00:00] [SPEAKER_00]: Уже готово?\r\n[00:01] [SPEAKER_01]: Да, готово.']
 ]){
  const [file]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:label,exact:true}).click()]);
  expect((await readFile(await file.path(),'utf8')).trim()).toBe(expected);
 }
});
