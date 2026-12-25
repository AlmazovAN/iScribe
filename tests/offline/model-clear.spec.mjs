import {test,expect} from '@playwright/test';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {gigaFiles} from '../../src/ml/gigaFiles.ts';

test('clear only the selected model, including partial files',async({page})=>{
 await page.goto(pathToFileURL(resolve('dist/iScribe.html')).href);
 const broom=name=>page.getByRole('button',{name:'Очистить кэш '+name,exact:true});
 await expect(page.locator('.clear-model')).toHaveCount(4);
 await expect(broom('Whisper Small')).toBeDisabled();
 await page.evaluate(async models=>{
  const cache=await caches.open('transformers-cache');
  for(const name of ['whisper-small','whisper-base']){
   for(const file of ['config.json','tokenizer.json','tokenizer_config.json','preprocessor_config.json','onnx/encoder_model_quantized.onnx','onnx/decoder_model_merged_quantized.onnx']){
    await cache.put('https://huggingface.co/onnx-community/'+name+'/resolve/main/'+file,new Response('fixture'));
   }
  }
  await new Promise((ok,fail)=>{
   const req=indexedDB.open('iscribe-gigaam-1',1);
   req.onupgradeneeded=()=>req.result.createObjectStore('weights');
   req.onsuccess=()=>{
    const tx=req.result.transaction('weights','readwrite'),store=tx.objectStore('weights');
    for(const f of Object.values(models['gigaam-v4-rnnt'])){
     store.put(f.size,f.hash);store.put(new Uint8Array(1),f.hash+':0');
    }
    store.put(new Uint8Array(1),models['gigaam-multilingual-v2'].encoder.hash+':0');
    tx.oncomplete=()=>{req.result.close();ok()};
    tx.onabort=()=>fail(tx.error);
   };
   req.onerror=()=>fail(req.error);
  });
 },gigaFiles);
 await page.reload();
 await expect(broom('Whisper Small')).toBeEnabled();
 page.once('dialog',d=>d.dismiss());
 await broom('Whisper Small').click();
 await expect(broom('Whisper Small')).toBeEnabled();
 for(const name of ['Whisper Small','GigaAM v4 RNN-T','GigaAM Multilingual v2']){
  await expect(broom(name)).toBeEnabled();
  page.once('dialog',d=>d.accept());
  await broom(name).click();
  await expect(page.getByRole('alert')).toContainText('Кэш '+name+' очищен.');
  await expect(broom(name)).toBeDisabled();
 }
 await page.reload();
 await expect(broom('Whisper Base')).toHaveCount(0);
 expect(await page.evaluate(async()=> (await (await caches.open('transformers-cache')).keys()).some(r=>r.url.includes('/whisper-base/')))).toBe(true);
 await expect(broom('Whisper Small')).toBeDisabled();
 expect(await page.evaluate(()=>new Promise(resolve=>{
  const req=indexedDB.open('iscribe-gigaam-1');
  req.onsuccess=()=>{
   const count=req.result.transaction('weights').objectStore('weights').count();
   count.onsuccess=()=>resolve(count.result);
  };
 }))).toBe(0);
});
