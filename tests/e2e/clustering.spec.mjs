import {test,expect} from '@playwright/test';

test('clustering toggle and real Rust/WASM execute in Chromium without models',async({page})=>{
 await page.goto('/tests/e2e/harness.html');
 const group=page.getByRole('group',{name:'Кластеризация'});
 await expect(group.getByRole('button',{name:'RUST',exact:true})).toHaveAttribute('aria-pressed','true');
 await group.getByRole('button',{name:'JS',exact:true}).click();
 await expect(group.getByRole('button',{name:'JS',exact:true})).toHaveAttribute('aria-pressed','true');
 await group.getByRole('button',{name:'RUST',exact:true}).click();
 await expect(group.getByRole('button',{name:'RUST',exact:true})).toHaveAttribute('aria-pressed','true');
 const result=await page.evaluate(async()=>{
  const {rustCluster}=await import('/src/ml/clusteringBackend.ts');
  const {clusterEmbeddings}=await import('/node_modules/@yourdevice/engine/dist/diarize.js');
  const rows=Array.from({length:501},(_,i)=>Float32Array.from({length:32},(_,j)=>(i%3===j%3?1:-.1)+Math.sin(i*j)*.08));
  return {js:clusterEmbeddings(rows,.6,400),rust:rustCluster(rows,.6,400)};
 });
 expect(result.rust).toEqual(result.js);
 expect(new Set(result.rust).size).toBe(3);
});
