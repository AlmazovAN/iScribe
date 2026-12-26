# RM-04 — GPU-resident GigaAM architecture

## Objective
Reduce ASR wall time below the observed 416.9 s baseline (93 windows, 2319.888 s audio) without degrading transcript/timestamps, exhausting memory, or changing the medium/max contract. Latest 2+2 run: 455.4 s; mean matched-window time 18.23 s vs 16.39 s. Overlap is logical dispatch, not physical GPU occupancy.

## Evidence and limits
Current v4 WebGPU worker runs only the encoder through WebGPU; Mel is JS and predictor/Joint are WASM. Encoder data is accessed on the host; per-frame Joint logits are scanned by JS. ORT operator placement, GPU time and aggregate system RAM remain unverified. Four worker realms do not guarantee isolation on integrated GPU hardware. No DFT/FFT work in this plan. No model changes or speaker changes in RM-04.1.

## Steps (each independently accepted)
1. RM-04.1: numeric per-window phase times, sizes and invocation counts in the existing diagnostic export. Worker wall time includes waiting and runtime overhead; no claims about physical utilization. Profile Mel, encoder, frame copy, predictor, Joint, argmax and formatting. No new polling or audio capture.
2. RM-04.2: probe pinned ONNX runtime/WebGPU compatibility for predictor, Joint, argmax and actual graph placement on user hardware. Validate GPU-resident encoder outputs and explicit device ownership; measure transfer and host synchronization where the runtime exposes them. CPU/WASM fallback remains.
3. RM-04.3: GPU Joint + argmax with device-resident encoder/prediction data; return small token IDs instead of full logits. Trial bounded batch or blank-frame search only when graph shapes and greedy equivalence allow; preserve token order, timestamps and per-frame symbol cap.
4. RM-04.4: trial GPU prediction network and recurrent state. If native graph ops are unsupported, assess equivalent graph decomposition and masked batched greedy steps, without changing weights. No CPU fallback pretending to be GPU. Keep independent per-window states.
5. RM-04.5: evaluate one GPU host per selected device sharing resident graph weights and two logical window contexts; do not share device objects across Worker realms. Compare existing independent sessions and bounded batching on real hardware. ResourceManager admits work based on actual phase/throughput and memory restrictions, not guessed GPU utilization. CPU worker budget remains 2; medium/maximum differ solely by discrete GPU eligibility. No promise of physical isolation.
6. RM-04.6: repeat same recording under controlled launch/power conditions; acceptance requires faster ASR than baseline, unchanged quality and timestamps, no extra failures, bounded memory and preservation of local HTML/checkpoint contract.

References: https://onnxruntime.ai/docs/tutorials/web/ep-webgpu.html ; https://www.isca-archive.org/interspeech_2024/galvez24_interspeech.pdf (CUDA study is architectural inspiration, not a browser implementation or speed promise).

## RM-04.1 diagnostic use
Export normal diagnostic JSON with logging enabled: successful GigaAM window-result events include gigaCompute and the actual lane/backend. Group by lane, sum/median phase wall durations and call counts. Host duration minus worker duration is unassigned orchestration/transfer/wait, not measured GPU copy time. Old logs and failed windows can lack observations. Existing Windows memory profiler can supplement CPU/system RAM readings; no browser RAM metric is inferred.
