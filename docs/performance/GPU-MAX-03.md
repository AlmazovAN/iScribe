# GPU-MAX-03 — Local acceptance and real-device profiling

Integrated PRs #103 and #104; no FFmpeg, model, dtype, workflow or checkpoint policy changes. Run the existing stable local BAT/PowerShell launcher. All existing gates remain mandatory; no cloud dispatch or manual main merge before acceptance.

## Hardware procedure
1. After successful local CI, open the rebuilt standalone HTML normally. Connect AC power, use consistent Windows power settings and browser, and close unnecessary applications. Use a new job with the same 12-minute recording, Whisper Small, Russian and maximum mode; record wall time, RTF, ASR timings and external CPU/GPU/RAM observations. Keep cold and warm runs separate; at least three repeats for quantitative comparison.
2. Finish or safely stop any current job before reloading. Append `#gpu-profile=1` to the HTML URL and reload. Confirm the profiling notice. Run a new job using identical settings. Download the existing Logging JSON after completion. Inspect benchmark.performanceProfiler.executionEvidence and gpuKernelProfile: requested/reported windows, event counts and raw durations. Missing events are inconclusive; timestamp units and callback attribution remain unverified. Profiling affects throughput; do not compare profiled runs directly against normal speed baselines.
3. Remove the URL fragment and reload to return to ordinary operation. Keep all audio and transcripts local. Check checkpoints, exported text quality, memory stability, failure recovery and backend consistency. Share only privacy-safe diagnostic JSON.

## Status
Repository integration and review complete. Local npm/Playwright tests and physical hardware acceptance NOT TESTED. High-performance adapter preference is advisory, applied only at new session initialization. Encoder Graph Capture, decoder KV cache, IO binding and token metrics remain unimplemented pending actual installed dependency source audit and hardware evidence. No speedup claimed. Main and standalone publication pending local gates.
