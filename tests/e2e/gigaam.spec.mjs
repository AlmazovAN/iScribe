import {test,expect} from '@playwright/test';

test('GigaAM shares one selection with Whisper and uses five responsive tiles',async({page})=>{
 await page.goto('/tests/e2e/harness.html');
 const cards=page.locator('.models .model');
 await expect(cards).toHaveCount(5);
 await expect(cards.last()).toHaveClass(/\bspeakers\b/);
 const radios=page.getByRole('radio');
 await expect(radios).toHaveCount(4);
 await expect(radios.nth(2)).toBeChecked();
 for(const width of [1366,768,360]){
  await page.setViewportSize({width,height:900});
  await expect(page.getByRole('group',{name:'Устройство GigaAM v4 RNN-T'})).toHaveCount(0);
  const rects=await cards.evaluateAll(nodes=>nodes.map(el=>el.getBoundingClientRect().toJSON()));
  if(width>1000){
   for(const rect of rects)expect(rect.y).toBe(rects[0].y);
  }else if(width<=560){
   for(let i=1;i<rects.length;i++)expect(rects[i].y).toBeGreaterThan(rects[i-1].y);
  }else{
   expect(rects[0].y).toBe(rects[1].y);
   expect(rects[2].y).toBe(rects[3].y);
   expect(rects[4].y).toBeGreaterThan(rects[3].y);
  }
  for(const rect of rects)expect(rect.right).toBeLessThanOrEqual(width);
 }
 for(const i of [2,3,0]){
  await radios.nth(i).check();
  await expect(page.locator('.models .selected')).toHaveCount(1);
  await expect(radios.nth(i)).toBeChecked();
 }
});

test('performance is the only user-facing compute control',async({page})=>{
 await page.goto('/tests/e2e/harness.html');
 const group=page.getByRole('group',{name:'Производительность'});
 for(const name of ['Экономичная','Средняя','Максимальная']){
  const button=group.getByRole('button',{name,exact:true});
  await button.click();
  await expect(button).toHaveAttribute('aria-pressed','true');
 }
 await expect(page.getByRole('group',{name:'Устройство GigaAM v4 RNN-T'})).toHaveCount(0);
});
