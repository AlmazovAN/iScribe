# PERF-MAX-04 — Local release acceptance

Stages: PR #99 (instrumentation), #100 (restore bounded lookahead), #101 (adaptive maximum prefetch). No model, FFmpeg or workflow changes.

## Mandatory local gates
Run the stable BAT/PowerShell launcher from main. All existing npm ci, typecheck, lint, unit, build and Playwright gates remain mandatory. No cloud dispatch. Do not merge main manually before the launcher accepts the exact candidate.

## Real-device comparison
Use the same audio, browser, model, language, diarization and power conditions. Keep cold/warm runs separate. Record baseline and candidate eco/medium/max, at least three independent runs per condition using existing hardware benchmark. Include full decode and streamed audio, recovery fixture, long recording and queue. Check complete committed windows, identical text or reference WER, no duplicate segments, no hangs, and valid recovery. Compare median wall time, RTF, p95 ASR, prefetch wait, host dispatch, and external RAM/GPU measurements. Trial thresholds are hypotheses, not a speedup guarantee. The browser memory hint is not free RAM; standalone WASM remains single-threaded. GPU configuration and concurrent ASR unchanged.

## Status
Repository review and stage integration completed; local CI, physical hardware benchmark and actual speedup NOT TESTED. Main and dist publication pending local gates. No audio or transcripts in remote logs.
