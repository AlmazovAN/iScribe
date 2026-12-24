import {test,expect} from '@playwright/test';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

test('model and logging survive F5 only within the current standalone tab',async({page,context})=>{
 const url=pathToFileURL(resolve('dist/iScribe.html')).href;
 const check=async(tab,model,logging,change=false)=>{
  await expect(tab.getByRole('radio',{name:model})).toBeChecked();
  await tab.locator('footer .diagnostics-link').click();
  const toggle=tab.getByRole('switch',{name:'Логирование'});
  await expect(toggle).toBeEnabled();
  await expect(toggle).toBeChecked({checked:logging});
  if(change)await toggle.setChecked(!logging);
  await tab.keyboard.press('Escape');
 };
 const device=(tab,name)=>tab.getByRole('group',{name:'Устройство GigaAM v4 RNN-T'}).getByRole('button',{name,exact:true});
 await page.goto(url);
 await expect(device(page,'GPU')).toHaveAttribute('aria-pressed','true');
 await device(page,'CPU').click();
 await check(page,'GigaAM v4 RNN-T',false,true);
 await page.getByRole('radio',{name:'Whisper Small'}).check();
 await page.reload();
 await check(page,'Whisper Small',true,true);
 await expect(device(page,'CPU')).toHaveAttribute('aria-pressed','true');
 await page.getByRole('radio',{name:'GigaAM Multilingual v2'}).check();
 await page.reload();
 await check(page,'GigaAM Multilingual v2',false,true);
 await page.reload();
 await check(page,'GigaAM Multilingual v2',true);
 await page.close();
 const reopened=await context.newPage();
 await reopened.goto(url);
 await expect(device(reopened,'GPU')).toHaveAttribute('aria-pressed','true');
 await check(reopened,'GigaAM v4 RNN-T',false);
});
