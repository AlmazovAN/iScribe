import {test,expect} from '@playwright/test';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

test('standalone imports public Drive file using settings captured on submission',async({page})=>{
 let finish;
 const wait=new Promise(resolveDownload=>{finish=resolveDownload});
 await page.route('https://www.googleapis.com/drive/v3/files/**',async route=>{
  const headers={'access-control-allow-origin':'*','access-control-allow-headers':'*'};
  if(route.request().method()==='OPTIONS')return route.fulfill({headers});
  if(route.request().url().includes('alt=media')){
   await wait;
   return route.fulfill({body:'mock',contentType:'audio/wav',headers});
  }
  return route.fulfill({json:{name:'from-drive.wav',size:'4',mimeType:'audio/wav'},headers});
 });
 await page.goto(pathToFileURL(resolve('dist/iScribe.html')).href);
 const modes=page.getByRole('group',{name:'Улучшение записи'});
 await expect(modes.getByText('Откл')).toHaveAttribute('aria-pressed','true');
 await modes.getByText('Авто').click();
 await page.getByLabel('Ссылка на файл Google Диска').fill('https://drive.google.com/file/d/synthetic/view');
 const submit=page.getByRole('button',{name:'Добавить файл'});
 await submit.click();
 await page.getByLabel('Ключ Google Drive API').fill('test-key');
 await submit.click();
 await expect(page.getByText('from-drive.wav · 0%')).toBeVisible();
 await modes.getByText('Макс').click();
 finish();
 const row=page.getByRole('article',{name:'from-drive.wav'});
 await expect(row).toBeVisible();
 await expect(row.getByText('Улучшение записи · Авто')).toBeVisible();
 for(const width of [1280,390]){
  await page.setViewportSize({width,height:900});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 }
});
