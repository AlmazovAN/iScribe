# PIPE-14 — Observability

Status: implementation prepared. Exact src/pipelineObservability.ts Git blob f06a2d36e03a581571961af94dc3ea802ada5ffa verified by git hash-object; compiled strict using TypeScript 5.8.3, ES2022, with a minimal stage-name dependency shim matching the current orchestrator. Node 22.16.0 smoke 7/7 PASS, including 6000 simulated events. Full project TypeScript 5.9.2, Vitest/IndexedDB, Playwright, build and actual hardware NOT TESTED. npm ping failed EAI_AGAIN in this session. Stacked on PIPE-13 #90. No Actions dispatch, main merge or deployment.

## Single diagnostic report

Existing iscribe.diagnostics.v1 retains its benchmark, decoder, PCM inspection, ASR quality, alignment, speakers, final quality, recovery ledger and recent trace. New optional pipelineObservability revision 1 is accumulated directly from the existing traceEvent path and exported under a separate field. No replacement of PERF-01–10 metrics or retry/checkpoint behavior. No new dependency, database schema or independent event writes. No source path, transcript, voice label, audio or arbitrary exception message included in the new summary; only closed codes and bounded numeric counters. The existing diagnostic format is not a security guarantee against arbitrary tampering with local stored data.

Per stage (preflight, decode, pcm-gate, vad, segmentation, asr, alignment, diarization, speaker-assignment, finalize, export):
- starts, completed/deferred/skipped/reused/failed/cancelled/requested/manual/interrupted outcomes;
- measured sample count, cumulative elapsed ms and maximum elapsed ms;
- latest observed stage/outcome, unfinished stage and last classified stage failure.

Elapsed time is the orchestrator's monotonic wall-clock duration, inclusive of waits, retries and writes. Skipped/reused stages without measured duration show null, not zero. A reused stage may have real measured retrieval/validation time if executed through run(). An interrupted stage lacks a reliable duration; the next job-start closes the previous observed unfinished stage as interrupted, without including time while the page was closed. A job-error/cancelled event closes an otherwise still-open stage. Failures count terminal stage outcomes, not every transient error; use existing recent trace and ledger for detailed causes and attempt history. The latest observed stage can be historical after reload; it is not proof of currently running inference.

## Checkpoints, recovery and resources

- Separate observed saved/reused/cleanup-failed artifact counts for full PCM, window PCM, ASR, VAD, alignment and diarization. Counts reflect events, not cache hit rate or measured time saved.
- Reservation, second-attempt reservation and exhausted-limit counts per recovery operation (full-decode, stream-open, stream-window, asr, diarization). Reservations do not prove Worker dispatch. Existing authoritative recovery ledger remains separate, including historical recovery limits.
- ASR attempts by engine-reported initialized backend (WebGPU/WASM/WebNN/unknown). No GPU operator assignment or GPU utilization inferred from a backend label. ASR attempts include unsuccessful calls and do not count RAW reuse as inference.
- Existing benchmark continues to provide RTF, wall times, ASR timing percentiles, model init, checkpoint persistence, main-thread Chromium JS heap samples, host PCM buffer observations, configured WASM thread data, resource policy and speaker metrics. Sampled heap maximum is not full process RAM, worker memory, GPU memory or a guaranteed true peak.
- Explicit null CPU/GPU utilization, system RAM usage, GPU VRAM, WASM memory usage and operator execution measurements in new summary. Device hints, requested configurations and resource policy are not hardware utilization.
- Expanded diagnostics panel "Этапы и ресурсы": stage seconds, starts, failure counts, last stage/outcome and last failure, retry reservations, artifact reuse events, reported backend counts and sampled JS heap. Collapsed by default. Detailed diagnostics JSON includes all existing and new data. Download request cleanup now runs even if anchor click throws.

Observations are optional job metadata persisted by existing commits/persist calls. They survive trace ring truncation (4096) and normal durable resume. No replay of older trace into new aggregate, so jobs before PIPE-14 may have no summary and prior unmeasured stages are not reconstructed. Counters represent retained observations, not authoritative all-time totals if the browser closed before a checkpoint write; live in-memory report may include not-yet-durable events. Fixed-size maps prevent growth with recording length. No changes to retry budgets, inference settings, experimental defaults or source handling.

## Adjacent PIPE-13 consistency fix

Remove the legacy empty-ASR-text exception after all windows were committed. Complete empty ASR now reaches the PIPE-13 final quality gate, which records empty-text warning and suppresses empty automatic TXT. This resolves the contradictory earlier guard and makes the intended empty-audio regression reachable. It does not declare that all speech was recognized.

## Verification and release

Seven exact-source Node smoke groups PASS: cumulative measured stages across runs; interruption without inferred downtime; failures/cancellation; artifact and reservation counts; 6000 events with bounded aggregate; closed projection and null unmeasured resources; no retroactive evidence. Seven matching Vitest helper cases plus JobRunner persisted observation/reload and diagnostic projection tests authored, NOT TESTED. Mandatory local CI unchanged. Run full local build and actual device acceptance on short, 12:18, 35:38 and known long 63:54 recordings. Compare stage totals and run timing carefully (different scopes); review actual backend in engine and OS Task Manager if utilization is needed, never infer from labels. Verify timeout/recovery/abort, trace eviction, persisted resume, no new per-event database writes, optional stage skip/reuse, empty text, diagnostics privacy, compact standalone UI and overhead. Real WebGPU/CPU/RAM metrics must be collected externally if required. #76/#78 reconciliation and previous real model acceptance remain required. Do not merge this stacked PR directly to main.
