import {test,expect} from '@playwright/test';

test('WebGPU kernels compile and complete on the browser adapter',async({page})=>{
 await page.goto('/tests/e2e/harness.html');
 const sample=await page.evaluate(async()=>{
  const adapter=await navigator.gpu?.requestAdapter();
  if(!adapter)return null;
  const {benchmark}=await import('/src/performance/gpuBenchmark.ts');
  return benchmark(adapter,AbortSignal.timeout(15000));
 });
 test.skip(!sample,'WebGPU unavailable');
 for(const key of ['matrix','fp32','parallel','copy'])expect(sample[key]).toBeGreaterThan(0);
});
