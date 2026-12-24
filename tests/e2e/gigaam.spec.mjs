import {test,expect} from '@playwright/test';

test('GigaAM shares one selection with Whisper and occupies the last row',async({page})=>{
 await page.goto('/tests/e2e/harness.html');
 const cards=page.locator('.models .model');
 await expect(cards).toHaveCount(6);
 const radios=page.getByRole('radio');
 await expect(radios).toHaveCount(5);
 await expect(radios.nth(3)).toBeChecked();
 for(const width of [1366,768,360]){
  await page.setViewportSize({width,height:900});
  const [gpu,cpu]=await cards.nth(4).getByRole('group',{name:'Устройство GigaAM v4 RNN-T'}).getByRole('button').evaluateAll(nodes=>nodes.map(el=>el.getBoundingClientRect().toJSON()));
  expect(cpu.y).toBe(gpu.y);
  expect(cpu.x).toBeGreaterThanOrEqual(gpu.right);
  const rects=await cards.evaluateAll(nodes=>nodes.map(el=>el.getBoundingClientRect().toJSON()));
  expect(rects[4].y).toBeGreaterThan(rects[3].y);
  if(width<=560)expect(rects[5].y).toBeGreaterThan(rects[4].y);
  else expect(rects[4].y).toBe(rects[5].y);
  expect(rects[4].x).toBe(rects[0].x);
  expect(rects[5].x).toBe(rects[1].x);
  expect(rects[5].right).toBeLessThanOrEqual(width);
 }
 for(const i of [3,4,0]){
  await radios.nth(i).check();
  await expect(page.locator('.models .selected')).toHaveCount(1);
  await expect(radios.nth(i)).toBeChecked();
 }
});
