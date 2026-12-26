# iScribe — project status (2026-11-25)

File selection and drop enqueue each saved recording in order. After reload the first queued row counts down for ten seconds before automatic resumption. An explicit pause requires manual resumption. Completed rows retain their current list number and show a check in the track circle. Stop controls apply to individual recordings. Model badges show cache, readiness and processed MB. The preparation bar uses reported sizes once both ONNX weights are known.

The default update launcher runs the full local CI after synchronizing `main`. It tests the merge candidate when a release PR is ready and tests current `main` otherwise. The verified standalone HTML replaces `dist/iScribe.html` after the checks pass.

Every audio row now displays its current list number, language, model and known backend. Queue controls are in the audio heading. The Whisper and Time codes rows both report percentages.

The Whisper counter always tracks the contiguous saved prefix. The window row shows each active ASR backend and its one-based window number only while inference is in progress. Deferred speaker work includes a reason when admission is denied or processing stops.

Decoder traces include time to the first ONNX decoder call, its elapsed time, and input/output KV tensor placement grouped by self- and cross-attention. Failed attempts can retain the latest worker snapshot.

WebGPU attempts now have a 70-second elapsed deadline in addition to the 60-second foreground budget. When an ASR failure interrupts background speakers, they can restart once when the recovery queue clears, WebGPU is ready, and resource policy permits it.

TXT export uses the earliest valid date from the filename, media tags or File.lastModified. The export name starts with an ISO date and a recording title.

The active Whisper window row keeps its place between inference calls and displays a dash during handoff.

## Short Whisper tail and worker recovery

When seek recovery starts less than two seconds from the end of a window, it includes two seconds of left audio context. The accepted timestamp remains the boundary for new output. Model preparation during worker recovery shows a reinitialization status and logs verified cache state and HTTP request count.

## Whisper seek recovery

The browser build patches the pinned Transformers.js Whisper seek loop. A zero, out-of-range or repeated tiny advance switches the uncommitted suffix to overlapping 12-second feature slices. Numeric seek positions are included in decoder diagnostics.

## Unified diagnostics

The footer opens the diagnostics dialog. Logging starts off on every page load. Enable it for the current session from the footer. One iscribe.diagnostics.v2 download contains chronological events linked to recording summaries by export-local numbers. Paused downloads use an IndexedDB snapshot. Operational transcript checkpoints remain independent.

## Unified streaming and CPU speakers

The application uses windowed audio for every input up to 512 MiB. Full PCM decoders are excluded from application routing and retained for test fixtures. Base and Small on WebGPU can start CPU diarization after the first durable window. ASR reads and planned rotations have priority over new speaker reads on one shared decoder. Speaker processing holds one 30-second source block and performs global clustering. Prefetch starts at two windows on WebGPU-capable devices reporting at least 8 GiB and can expand to four after sustained waits. The Google Drive / Colab demo and assets were removed.

## Whisper Base optimization parity

Base now shares Small’s WebGPU optimizations in Medium and Max. The worker requests GPU-resident encoder output, uses the fast timestamp processor and skips inner chunking for windows up to 30 seconds. Both models qualify for guarded speaker overlap on full PCM. Streaming speakers still run after ASR. Model files, precision, recovery and checkpoint formats are unchanged.

Medium remains the default and now shares the existing Max WebGPU pipeline, including timestamp acceleration, prefetch and speaker overlap eligibility. Saved selections and both recovery steps are preserved.

## Experimental Rust/WASM speaker clustering (2026-12-19)

- Model panel: **Кластеризация: JS / RUST** selects JS by default for new jobs. The chosen backend is captured at enqueue, including for the independent overlap worker. Older jobs without a saved choice use JS. An explicit retry may change clustering until final output or immutable word assignments are committed.
- Rust replaces only the engine's full `clusterEmbeddings` calculation (cosine, collapse guard, deterministic average linkage, bounded sampling and float32 centroids). Pyannote, WeSpeaker, smoothing, turn assembly, Whisper, ASR checkpoints and TXT exports are unchanged. The pinned engine hook is checksum-validated by `prepare:engine`.
- Compiled WASM (~24 KB) is committed as a generated base64 TS module (no network, new worker or extra runtime asset). Rebuild: `rustup target add wasm32-unknown-unknown`, then `node scripts/build-clustering-wasm.mjs` (Rust 1.100.1 used here).
- The diagnostic JSON `benchmark.speakerOptimization.lastPass.clustering` show requested/actual backend, vector count/dimension, JS/Rust ms and fallback. Rust timing includes instantiation and copying; both timings exclude model inference. A failed Rust attempt falls back to original JS, explicitly identified in diagnostics. No speech/no clustering call means no timing. No embeddings or audio are logged.
- Rust checkpoints use a separate requested-backend key; the old JS key remains unchanged. Reused checkpoints cannot be treated as fresh timing runs. Compare two fresh jobs with the same recording and mode.
- Synthetic Node parity and Chromium WASM execution pass; **real audio / device acceptance NOT TESTED**. Experimental draft only; no automatic publication.

## Local build

- `npm run build` produces the single application file `dist/iScribe.html` with the browser runtime and licenses embedded. Model weights are retrieved separately on first use.
- The standalone HTML passes the embedded WASM bytes to each engine worker so ONNX can initialize when opened from disk.
- `npm run build:web` produces the GitHub Pages package in `dist-web/`, including the Service Worker.

- Source files up to 500 MiB are accepted. Recordings above 128 MiB use windowed decoding and retain ASR checkpoints. Streamed recordings can exceed one hour and produce TXT with optional timestamps.

- The Google Drive / Colab tab is a browser-only UI prototype with a simulated queue, checkpoints, recovery, TXT downloads and idle shutdown.

- The local Diagnostics section under the ML status bar groups hardware acceptance, offline readiness, PCM checks, the per-record event log and JSON reports.

- The recognition list follows FIFO, with completed recordings at the bottom. Removing a queue slot preserves source audio and checkpoints. Speaker-model preload can be requested during processing and runs between jobs.

- Audio rows show model and queue status together. The progress meter displays the active Whisper window, saved timecodes and speaker progress.

## Integration status

- The deployed `main` contains merged PR-13–18 and PR-20; PR-19 was closed as a duplicate.
- PR-21–31 are **stacked PRs**, not yet merged into `main`. The code of each subsequent PR builds on the previous PR branch. Passing each intermediate CI is **not** a pass on final integrated `main`.
- PR-31: compact UI, secondary action menus, visible release SHA, user-facing file-storage errors, and a distributable-package preflight. See `docs/PR31_UI_RELEASE_PREP.md`.
- The public ChatGPT Site `https://iscribe-alexander.politebook7.chatgpt.site/` **has not been updated as part of PR-21–31**. The GitHub Pages manual workflow is a separate deployment target and is not an automatic ChatGPT Sites publisher.

## Automated CI history — mocked ML, not hardware

| PR | Key change | Recorded CI |
| --- | --- | --- |
| PR-21 | Project baseline and documentation | Baseline browser image issue; corrected in PR-22 |
| PR-22 | Privacy-safe per-window ASR trace | [PASS](https://github.com/AlmazovAN/iScribe/actions/runs/45428607603) |
| PR-23 | Decoded PCM and window validation | [PASS](https://github.com/AlmazovAN/iScribe/actions/runs/45553718206) |
| PR-24 | ML lifecycle and stuck-Worker recovery | [PASS](https://github.com/AlmazovAN/iScribe/actions/runs/45554707262) |
| PR-25 | Append-only IndexedDB ASR checkpoints | [PASS](https://github.com/AlmazovAN/iScribe/actions/runs/45555953603) |
| PR-26 | Offline application shell and WASM cache | [PASS](https://github.com/AlmazovAN/iScribe/actions/runs/45556821903) |
| PR-27 | Durable FIFO after reload | [PASS](https://github.com/AlmazovAN/iScribe/actions/runs/45652681765) |
| PR-28 | Conservative speaker alignment | [PASS](https://github.com/AlmazovAN/iScribe/actions/runs/45654520756) |
| PR-29 | Persistent performance benchmark reports | [PASS](https://github.com/AlmazovAN/iScribe/actions/runs/45656263805) |
| PR-30 | Hardware evidence and acceptance protocol | [PASS](https://github.com/AlmazovAN/iScribe/actions/runs/45660740952) |
| PR-31 | Final UI and release-package gate | **PENDING** until exact branch CI completes |

Tests above use synthetic audio and simulated inference. They confirm program logic and browser behavior, **not** true Whisper/GPU performance.

## Not yet verified on the user's device

- Original 14:31 / 33.3 MB MP3 with **real Whisper Small on WebGPU**, all 35 windows, true text quality, and robust recovery.
- Offline recognition using locally cached weights and ONNX/WASM on target hardware.
- Real GPU-device-loss → WASM fallback.
- Speaker quality on the 97-turn/300-segment/123-unlabeled historical sample (no human-labeled reference yet).
- Browser process RAM/VRAM, 30- and 60-minute stability, actual model cold/warm benchmarks.
- Live-site deployment correctness, service-worker update lifecycle, and migration of old IndexedDB v1 data to v2.

All real-hardware gates HW-1–HW-7 are **NOT TESTED**.

## Release sequence

1. Complete PR-31 CI including `npm run release:check`.
2. Integrate PR-21 → PR-22 → ... → PR-31 in order, checking branches and conflicts, without skipping dependencies.
3. Run full CI on `main`: TypeScript, ESLint, Vitest, Vite production build, release-package preflight, normal and offline Chromium acceptance.
4. Verify v1→v2 IndexedDB migration and rollback safety; an old v1-only build cannot access an already upgraded v2 database.
5. Perform real HW-1/HW-2 and remaining hardware scenarios according to `docs/PR30_HARDWARE_ACCEPTANCE.md`.
6. Only with an explicit release decision, publish using the **actual** ChatGPT Sites workflow; verify visible build SHA, HTTPS, cache, TXT and checkpoint behavior on the published URL. This work has not been performed by PR-31.


## Streaming reliability PR-01–07 (2026-11-26)
Stacked PRs #36–41 plus PR-07 cover the 41/154 stall, stage watchdogs, two durable recovery reservations per window (five per job), split fallback, proactive rotation, and isolated inspection. See [streaming acceptance protocol](STREAM_RECOVERY_ACCEPTANCE.md). PR-06 verify: 161/161 tests, [CI](https://github.com/AlmazovAN/iScribe/actions/runs/45803738028). PR-07 CI and real 63:54 MP3 acceptance must be recorded independently. No deployment claimed.

## PERF-01 (candidate)
Optional performance profiler in Benchmark JSON and Diagnostics, preserving v1 jobs and checkpoint semantics. See [PERF-01](performance/PERF-01.md). No hardware acceptance or speedup claimed.

## PERF-02 (candidate; depends on PERF-01)
Three existing buttons now persist preference and control checkpoint-boundary pacing; WASM/prefetch targets are subsequently wired in PERF-04/05. See [PERF-02](performance/PERF-02.md). No hardware speedup or energy savings claimed.

## PERF-03 (candidate)
Opt-in local backend comparison and cached selection for medium/max, retaining bounded WASM recovery. See [PERF-03](performance/PERF-03.md). Real hardware results pending.

## PERF-04 (candidate; depends on PERF-03)
WASM thread configuration wired into ASR Worker; optional isolated loopback preview (`npm run serve:isolated`), standalone remains single-threaded. See [PERF-04](performance/PERF-04.md). Actual parallel inference and speedup not yet verified.

## PERF-05 (candidate; depends on PERF-04)
Bounded streamed-audio lookahead integrated with Resource Manager, no parallel decoder reads or speculative storage writes. See [PERF-05](performance/PERF-05.md). Real hardware speedup pending.

## PERF-06 (candidate; depends on PERF-05)
Direct resampling-buffer mixing, bounded reusable ASR dispatch storage, explicit ASR Worker cleanup and conservative idle release. See [PERF-06](performance/PERF-06.md). Actual RAM savings pending hardware validation.

## PERF-07 (candidate; depends on PERF-06)
Coalesced intermediate trace writes, immediate atomic checkpoints, stable memoized queue rows, throttled noncritical engine progress and lazy closed log rendering. See [PERF-07](performance/PERF-07.md). Real-device savings pending.

## PERF-08 (candidate; depends on corrected PERF-07)
Speaker WASM thread policy, indexed alignment and progress-milestone diagnostics. WASM/q8 retained. See [PERF-08](performance/PERF-08.md). GPU/batching and real-device performance not confirmed.

## PERF-09 (candidate; depends on PERF-08)
Local comparative benchmark imports, run provenance, combined evidence export and T01–T10 protocol. See [PERF-09](performance/PERF-09.md). Actual hardware results NOT TESTED.

## PERF-10 — integrated candidate
PERF-01–08 exact-head CI PASS; PERF-09 original CI failed due to ambiguous file/scenario test selectors, corrected in 2ac6983. Final integration CI and actual hardware gate are independent. See [PERF-10](performance/PERF-10.md) for verified run IDs, remaining limits and local commands. Older integration notes above are historical; the final candidate is based on main dfdd1ebcabdae45e3a3ba3c4e003929e3c832785. Do not equate source integration with publication.

## GPU-08 — Hybrid Execution Pipeline (candidate)
Existing PERF-05 bounded streamed-audio lookahead is scheduled before in-flight attempt metadata persistence, allowing earlier preparation without starting ASR before the durable write. Optional timing fields record scheduling lead; no GPU utilization or actual acceleration claim. See [GPU-08](performance/GPU-08.md). Full CI and real-device acceptance pending.

## GPU-09 — Adaptive Performance Manager (candidate)
A bounded per-run prefetch-depth trial is wired into ResourceManager and successful streamed-audio consumption. It changes neither selected/effective mode nor WASM thread target; it never exceeds profile, memory or recovery ceilings. See [GPU-09](performance/GPU-09.md). Full CI and hardware acceptance pending.

- Local pipeline v7 candidate: manifest-based selection and stage ancestry checks, one candidate per invocation. Windows regression and end-to-end acceptance pending; not a claim of release readiness.


## DIAG-01 — компактная диагностика
Одна постоянно видимая строка: выбор записи, текущий номер окна, единый JSON с событиями и вложенным бенчмарком. Отдельные ручные проверки, аппаратная панель, ручная калибровка и панель кэша удалены. Автоматическая проверка PCM, восстановление, кэш моделей и регистрация service worker сохранены. Схема старых заданий совместима; исторические поля не мигрируют. Аппаратная приёмка и локальный CI: NOT TESTED до выполнения локального конвейера. Сбой второго окна Whisper в standalone/WebGPU не исправлен; нужен повтор с единым журналом и данными текущей попытки. `elapsedSinceAttemptEventMs` — время с события перед dispatch, не чистое время GPU. Сравнение с предыдущей версией и изоляция повторного использования PCM требуются для подтверждения причины.


## DEC-01 experimental candidate

Alternate FFmpeg.wasm full-file decoding is opt-in; legacy remains default, large files still use MediaBunny. See docs/DEC-01_FFMPEG_CORE.md. Local CI and actual browser/hardware acceptance NOT TESTED; no release or deployment.


## DEC-02 experimental candidate

FFmpeg opt-in now covers the windowed route through WORKERFS and exact-length PCM gates. Legacy remains default. See docs/DEC-02_STREAMING_QUALITY.md. Local and hardware acceptance NOT TESTED.


## DEC-03 experimental candidate

Persisted decoder identity, typed FFmpeg diagnostics and bounded automatic recovery. See docs/DEC-03_RECOVERY_DIAGNOSTICS.md. Local tests NOT TESTED.


## DEC-04 release candidate

New jobs default to FFmpeg in the candidate; legacy retained for pinned checkpoints and explicit comparison. Native CLI synthetic reference experiment observed PASS; local CI, real browser FFmpeg and hardware acceptance NOT TESTED. See docs/DEC-04_ACCEPTANCE_RELEASE.md. Public binary distribution pending GPL review.


DEC-04 local iteration 1: dependencies/typecheck/lint/Vitest 234/234 PASS; Playwright 14/16, two valid WAV stream opens FAIL at FFprobe. Candidate patch addresses known core 0.12.10 false -1 and reads validated JSON from a fresh file; new probe diagnostics. Revised candidate NOT TESTED; no main merge.


DEC-04 iteration 2: Vitest 238/238, primary Playwright 16/16, standalone/web builds and web preflight PASS; offline 5/6 (file:// FFmpeg only). Standalone worker transport changed to inline core and cloned compressed Blob; revised candidate pending local CI.


DEC runtime follow-up: main 918d0f1 local CI PASS (239 unit, 22 browser); real full FFmpeg decode exit 1 twice, root cause unknown. New bounded diagnostic categories and real synthetic MP3 browser test; revised candidate NOT TESTED. Strict decode/PCM policies unchanged.

## PIPE-02 candidate
Shared PCM gate now exposes numeric quality evidence and absolute source positions in normal/streamed/prefetched paths. No change to PCM, retry policy or storage schema. Six isolated logic checks PASS; exact candidate local CI and real hardware NOT TESTED. See [PIPE-02](PIPE-02_AUDIO_QUALITY_GATE.md).

## PIPE-03 candidate
JobRunner now executes nine existing operations via a typed run-local controller. ASR/speaker methods separated, stage lifecycle reported, existing atomic checkpoints retained. Standalone controller tsc + 7/7 Node smoke PASS; full CI and real hardware NOT TESTED. See [PIPE-03](PIPE-03_PIPELINE_ORCHESTRATOR.md).

## PIPE-04 candidate
CheckpointManager stores full PCM, temporary stream window PCM, RAW ASR and RAW speaker intervals independently in additive IndexedDB v3; existing durable text transaction retained. Exact manager tsc + Node Web Crypto 8/8 PASS; full CI, real migration and hardware NOT TESTED. Old v2 binaries cannot reopen upgraded DB. See [PIPE-04](PIPE-04_CHECKPOINT_MANAGER.md).

## PIPE-05 candidate
RecoveryLedger revision 1 counts durable reservations for full/stream decode, initial stream open, ASR and diarization. Two attempts per unfinished operation, global 10 recoveries, existing tighter decoder caps retained; compatible RAW can be reused at exhaustion. Standalone exact manager tsc and 8/8 Node PASS; full CI and actual hardware NOT TESTED. See [PIPE-05](PIPE-05_RECOVERY_MANAGER.md).

## PIPE-06 candidate
Resource lifecycle policy adds early release of unused/incompatible models, 120s idle lease, guarded Worker retirement and queue pause on unconfirmed termination. FFmpeg cleanup preserves pending request settlement and Blob URL release. Standalone exact helper tsc + 5/5 Node PASS; full CI and hardware NOT TESTED. See [PIPE-06](PIPE-06_RESOURCE_LIFECYCLE.md).

## PIPE-07 candidate
Opt-in full-PCM Silero v5.1.2 advisory VAD, pinned upstream revision/blob, stateful frame processing and local RAW map checkpoint. Baseline fixed windows unchanged; long stream VAD deferred. Exact vad.ts tsc + 6/6 synthetic inference Node checks PASS; real model/ORT/build/CI NOT TESTED. See [PIPE-07](PIPE-07_VOICE_ACTIVITY_DETECTION.md).

## PIPE-08 candidate
Opt-in pause-aware full-PCM segmentation, 30s max with unchanged 5s overlap and full source coverage. Immutable plan pinned before ASR; legacy jobs and streaming remain fixed. Actual plan used in UI and diagnostics. Exact planner/VAD tsc + 6/6 Node smoke including 1000 generated maps PASS; real VAD/full CI/quality NOT TESTED. See [PIPE-08](PIPE-08_SPEECH_SEGMENTATION.md).

## PIPE-09 candidate
ASR QA inspects saved RAW before commit, preserves existing hard timestamp validation and adds advisory repeat/near-silence/density/timestamp evidence; atomic summary and local WER script. Exact helper tsc + 7/7 Node and exact script 4/4 smoke PASS; full CI/real accuracy NOT TESTED. No engine option, batching or automatic text suppression change. See [PIPE-09](PIPE-09_WHISPER_ASR_QUALITY.md).

## PIPE-10 candidate
Opt-in full PCM Wav2Vec2 CTC word alignment (RU/EN pinned q8 candidates), original text retained, separate versioned RAW artifact and private JSON word export. Exact CTC helper strict tsc + 7/7 Node groups PASS including 200 exhaustive short cases; actual ONNX/browser/full CI NOT TESTED. TXT and speaker assignment unchanged. See [PIPE-10](PIPE-10_FORCED_ALIGNMENT.md).

## PIPE-11 candidate
Production turn bounds/unknown-label handling plus opt-in word speaker assignment via validated CTC intervals. Preserve full-pass global clusters on word-mode replay; atomic speaker rows/numeric summary, no change to model clustering. Exact helper/dependencies strict tsc + 6/6 Node smoke PASS; full CI/real acoustic quality NOT TESTED. Streamed route remains without speakers. See [PIPE-11](PIPE-11_SPEAKER_DIARIZATION.md).

## PIPE-12 candidate
Non-preemptive high/normal priority with FIFO within each level; persistent queue pause, explicit resume, shared UI/scheduler order and storage guards. Exact queueManager.ts strict tsc + 5/5 Node smoke PASS; JobRunner/IndexedDB/Playwright/build/full CI NOT TESTED. See [PIPE-12](PIPE-12_QUEUE_MANAGEMENT.md).

## PIPE-13 candidate
Final structural quality report, durable output readback before terminal commit, pending-finalization replay without neural inference, controlled automatic/manual TXT and recovery export. Exact finalQuality.ts strict tsc + 8/8 Node PASS; full CI/IndexedDB/Playwright/build NOT TESTED. See [PIPE-13](PIPE-13_FINAL_QUALITY_EXPORT.md).

## PIPE-14 candidate
Bounded cumulative stage timings/outcomes, artifact reuse, recovery reservation and engine-reported ASR backend counts in existing durable job metadata; unified JSON. Exact helper strict tsc + 7/7 Node PASS including 6000 events; full CI/IndexedDB/Playwright/hardware NOT TESTED. CPU/GPU utilization, system RAM/VRAM/WASM usage remain unmeasured. Fix legacy empty-ASR guard for PIPE-13 warning path. See [PIPE-14](PIPE-14_OBSERVABILITY.md).

## PIPE-15 integration candidate
PIPE-00–14 stack ancestry verified against audited main; prepare history-preserving integration branch and draft final PR. Fix backend telemetry at actual ASR dispatch after recovery setup. #76 decoder acceptance/reconciliation BLOCKED; integrated npm/TypeScript/lint/Vitest/Playwright/build, real-device and optional-model acceptance NOT TESTED (DNS failures). See [PIPE-15](PIPE-15_BUSINESS_PIPELINE_RELEASE.md).

DEC frame recovery candidate: actual full-route failure classified damaged-frame/other twice. One durable timestamp-compensated recovery before any checkpoint, strict default and validation/diagnostic gate; streaming unchanged. Native synthetic damaged MP3 experiment PASS; new browser regression and real recording NOT TESTED. See DEC-06_FRAME_RECOVERY.md.


## PERF-MAX-01
PERF-MAX-01 extends the existing profiler with host dispatch and prefetch wait observations. Resource policy and FFmpeg remain unchanged.


## PERF-MAX-02
Restore bounded read-only lookahead after successful foreground decoder recovery. Keep one producer and one ASR inference; no changes to FFmpeg, model or WASM configuration.


## PERF-MAX-03
Max mode may trial a second bounded PCM slot when the browser memory hint is 8 to less than 16 GiB, WebGPU API exists, and three consecutive prefetch waits exceed or equal 100 ms. Three consecutive further misses lock back to one; recovery caps remain.


## GPU-MAX-01
Optional GPU kernel callback aggregates now flow from the actual ASR worker to job diagnostic JSON. Default builds remain unprofiled unless opted in at launch.


## GPU-MAX-02
GPU-MAX-02 requests advisory high-performance WebGPU adapter selection before new ASR worker initialization in effective max mode; resident sessions remain unchanged.


## ENGINE-02
ENGINE-02: optional encoder-only graph capture experiment via guarded build transform; default unchanged.


### ENGINE-02 implementation
Pinned Transformers.js 4.3.1 source audited. Maximum mode uses equivalent Float32 Whisper timestamp mask fast path; optional encoder output residency and separate graph capture experiments. Export bounded encoder/fast-path counters per successful window.


## ENGINE-03
Opt-in #backend-compare=1 runs the first four identical full-decoded windows on WASM then WebGPU, fresh session per backend, no transcript/checkpoint commits or speaker pass. Export benchmark.backendComparison; initialization separate, text equality only, first window cold, no automatic winner. Fast timestamp experiment disabled by default after regression. Decoder evidence optional. Local gates/hardware NOT TESTED.


### ENGINE-04 (candidate)
Decoder per-call trace and optional session-run observations; diagnosis only. Real-device verification and local ADLS pending. See docs/performance/ENGINE-04.md.


### ENGINE-05 (candidate)

ENGINE-05: permanently static text-only progress; status/model moved above recording title. Local ADLS and hardware acceptance pending.

ENGINE-06 speaker-counter candidate: remove stage fraction and display final detected speaker cluster count, unknown while a speaker pass runs. Local tests pending.

ENGINE-07: bounded proactive WebGPU recovery at committed window boundaries in maximum mode; same-provider cached-model restart, once per execution. Hardware acceptance pending; RTF target not yet achieved.

## PARALLEL-01

Последовательный кандидат уточняет показ сохранённых окон, позицию Whisper и счётчик временных меток. В отчёте видны готовность PCM, выдача окна, поколение worker, фиксация и wall-clock ASR. Доступен ограниченный эксперимент с глубиной предварительной подготовки 2 или 4 для потокового маршрута. Архитектура, данные исторического прогона и статус аппаратной приёмки приведены в [PARALLEL-01](performance/PARALLEL-01.md).


## MEM-01 — Memory Profiler (candidate)
Opt-in #memory-profile=1 exports bounded page-session memory timeline in existing diagnostic JSON; Windows JSONL collector records system/browser/GPU counters. See docs/MEM-01.md. CI and hardware NOT TESTED; no provider/model/checkpoint changes.

## PLAN-D / D-01: baseline and observability (NOT TESTED)
Main priority: Whisper Small WebGPU + CPU PCM preparation + WASM Speakers, resource-gated overlap after correctness. Full PCM exists before ASR; prefetch only applies to streamed audio (speakers unavailable on that path). JobRunner awaits ASR and manager.diarize disposes ASR, so current execution is sequential. Real MEM-01 evidence: 30/30 ASR, 225 text rows, 59/59 speaker turns rejected; no verified parallel run. D-01 adds numeric speaker rejection reasons and optional system-wide top-20 private working sets, CPU, pool/standby and pagefile size telemetry; no backend/model/checkpoint changes. Diagnostic-only: no new concurrency or second Whisper. No raw speaker labels, transcript or audio in JSON. System process names/PIDs are opt-in and should be reviewed before sharing. All gates and Windows hardware NOT TESTED on this revision.


## D-02 — PCM ownership after Speakers (candidate; NOT TESTED)
D-01 real-device runs on 1c593eaae9c650cf7451cc4199ff06c75b0a8d2a: 30/30 windows, 225 rows, 59/59 raw turns rejected as outside duration, finalization failed with no final-quality report; speaker transport reported transferred. Root cause in source: postSpeakerAudio transfers full ArrayBuffer, detaching sender, while executeAudio used audio.length afterward for speaker alignment and final QA. Capture sample count before transfer and use for both. Preserve zero-copy; no model, interval unit, checkpoint format or alignment threshold changes. Failed speaker transfer with detached PCM must not retry the empty input; explicit resume reloads PCM and retains durable ASR. Intact-buffer bounded retry remains. Added real structuredClone transfer regression tests for success and retry/resume. Local gates and real hardware NOT TESTED. Accept on fresh same 30-window recording, correct 59-turn validation, nonzero coverage, final quality samples 11809152, expectedWindows 30, plain TXT preserved; actual speaker labels and accuracy require review. Existing partial jobs can be explicitly resumed; do not delete stored ASR.
D-01 comparison: no external collector ASR 440.98 s vs expanded external audit 554.48 s; identical 4317 decoder calls, 58 encoder calls and zero PCM wait. Collector duration median 1338 ms during ASR and visibility/background workloads differ, so causality not established. Use no external audit for speed acceptance; audit only for resource characterization. D-03 remains gated on verified D-02 output and available RAM.


## D-03 — Resource-gated Whisper GPU + Speakers CPU (candidate; NOT TESTED)
D-02 hardware log: 30/30 windows, 59/59 valid turns, 221/225 labeled rows; final QA warnings remain. ASR 365.81 s, Speakers 237.82 s, job 637.75 s. Last system run briefly had only 19 MB available RAM. No second Whisper. No changes to model weights, provider selection, diarization algorithm, FFmpeg or checkpoint format.

Opt-in only: append `#memory-profile=1&speaker-overlap=1&speaker-headroom-mb=N` to standalone HTML, where N is the actual available physical RAM in MiB from Task Manager before starting the job (not commit limit, installed memory or shared GPU capacity). Minimum 4096 MiB baseline; conservative provisional threshold, not a measured live reservation. Browser deviceMemory >=8 GiB and logicalProcessors >=4 are rounded device hints. If missing/low headroom or missing hints, leave overlap disabled. Max performance, actual WebGPU, Small, full PCM <=64 MiB, fresh multi-window job, cached speaker models, no pinned/adaptive plan, word alignment or previous recovery required. No claim that 4096 guarantees adequate memory or that the browser can see current OS RAM. Recheck before each run; on an 8 GB machine with <4 GiB available, keep sequential. Do not invent a headroom value. No default automatic parallel admission.

At the first durable ASR checkpoint (after model init), reserve a speaker attempt durably, create an independent ModelManager (only Speakers, one WASM thread), copy full PCM exactly once and transfer only the copy. Original PCM stays available for ASR, fingerprint/QA and fallback. Independent lifecycle and progress; no concurrent JobStore writes from auxiliary task. Main UI continues to show ASR progress until the join; simultaneous speaker progress is visible in memory timeline rather than a new UI bar. After ASR commit, release idle ASR and join result, reuse the existing raw-artifact save and mapping/QA path. The sequential pipeline observer measures the join/wait, while speakerPass measures complete auxiliary elapsed time; these durations overlap and must not be summed. One bounded sequential fallback (same durable retry ledger) on auxiliary failure, no ASR replay. Stop auxiliary on mode/backend change at committed boundary, ASR retry/restart or cancel; worker retirement failure blocks new work. Streamed, word alignment, resume, large PCM and other models retain sequential behavior. On unexpected OS memory pressure the browser cannot guarantee prevention of OOM; no live system monitoring inside file://. D-04 will investigate adaptive resource feedback and decoder.

Evidence: speaker-overlap-decision (reason and operator baseline), speaker-overlap-start, speaker-overlap-join/fallback; memory timeline speaker-overlap-start/finished/failed, two active workers while overlapping; no raw labels/audio/text in telemetry. No actual GPU/CPU simultaneous utilization claimed until hardware test. Tests cover admission, successful join after first checkpoint, transfer of copy, low RAM, failure fallback and cancel. Mandatory local gates NOT TESTED in connector environment. No Actions dispatch.

Hardware acceptance: run standard BAT for D-03, first run without overlap flag (control). If actual available RAM before job >=4096 MiB, enable opt-in using actual measured number, fresh same 30-window file (Small ru max, Speakers on). Keep other conditions constant; use application JSON without heavy external audit for speed comparison. Verify 30 durable windows, 59 valid turns on same fixture, 221/225 or better coverage (review actual speaker accuracy), nonzero measured overlap, no fallback on healthy run, plain TXT and final QA; compare three controls and three overlaps if device permits. Resource audit separately. If baseline cannot meet threshold, verify deferral and do not claim hardware overlap passed; prioritize memory reduction. No new UI control, live OS headroom API or full streaming support in D-03.


## D-03 AUTO — Automatic bounded overlap (candidate, local gates pending)

This amendment supersedes D-03's manual-headroom opt-in requirement. The D-03 sequential control (build 310fd23, 30 windows) completed in 639.66 s, ASR 361.42 s, Speakers 243.57 s; only one worker was active. The user explicitly requested actual concurrent execution. Normal Max-mode Small/WebGPU jobs now attempt Speakers overlap automatically after the first durable ASR window. No special URL or fabricated RAM value needed. Keep `#memory-profile=1` for telemetry; `#speaker-overlap=0` is the explicit sequential A/B control. Optional measured headroom input, if present, must still satisfy the previous 4096 MiB gate; if absent the measurement is explicitly unknown, not zero or proof of enough RAM.

The 8 GiB device hint / 4 logical processor floor, <=64 MiB PCM copy, cached model requirement, fresh multi-window full PCM eligibility, independent single-thread WASM worker and durable two-attempt ledger remain. Eco/Medium, non-WebGPU, streaming, other model, advanced alignment and prior recovery retain sequential behavior. On two comparable completed windows with median steady decoder session latency >=1.8x baseline and >=50 ms above baseline, stop auxiliary worker, continue ASR, then finish Speakers sequentially. Baseline is the first durable window; missing/changed visibility or unavailable evidence breaks the slowdown sequence. Existing stop on mode/backend change, ASR error/restart or cancel remains. This is a performance guard, NOT a live memory safety guarantee; OS/browser OOM can close the tab before graceful fallback. Last control had minimum 17 MB available during init and median 0.83 GB during ASR; close unnecessary applications/tabs before hardware trial. No second Whisper and no additional model downloads during overlap.

UI shows transient independent Speakers progress while Whisper proceeds, result-ready waiting for text, or sequential fallback. No invented speaker counts; existing ASR progress/checkpoint ownership is unchanged. Diagnostics: speaker-overlap-decision with overlapHeadroomKnown, speaker-overlap-start, speaker-overlap-stop with reason, speaker-overlap-join/fallback with overlapMs (host wall time between auxiliary start and earliest of actual auxiliary end / ASR completion), plus memory worker timeline. Not CPU/GPU busy-time evidence. New unit and runner regressions cover default enablement, explicit opt-out, known insufficient headroom, comparable slowdown and automatic overlap with unknown headroom. Local CI and hardware not run in connector environment. Acceptance: standard BAT, fresh same test audio, Small/ru/Max/Speakers on, URL #memory-profile=1, no manual RAM argument. Check two simultaneous activeWorkers, admission/start/positive overlapMs/join, quality and 30/30, compare with #memory-profile=1&speaker-overlap=0. If fallback, inspect stop reason and preserve checkpoints. No GitHub Actions dispatch.


## D-03 FIX — validated FFmpeg frame recovery and automatic Speakers overlap

Hardware control build 5f48fd8: 30/30 ASR windows, 4317 decoder calls, 892399 ms total; one completed full-decode retry, no ASR failures/restarts. The overlap decision was ineligible-job. The earlier global recovery count gate unintentionally rejected a successful FFmpeg frame recovery. Permit exactly one completed FFmpeg full-decode frame retry (attempts=2, cycle=1, recorded expected sample count, actual PCM integrity check passed with matching length, first ASR window committed without retry). No recovery counter reset, no extra retry allowance. Unknown recovery, ASR failures/restarts, resume, prior diarization, incompatible modes or unverified PCM still block overlap. Diagnostic decision now includes overlapJobBlock and overlapRecoveryCount. Existing device/cache/PCM-size/latency guards unchanged. Synthetic regression runs the actual runner frame retry path and checks auxiliary dispatch before window 2, one speaker pass and all checkpoints; unit checks reject unverified PCM and compute recoveries. Local mandatory gates and real-device parallel acceptance NOT TESTED. Re-run the same recording with Small/ru/Max/Speakers on and #memory-profile=1, keep tab visible and close unnecessary apps. Acceptance: admitted with recoveryCount=1, two instrumented workers, overlapMs>0 and successful join, no ASR replay, compare against sequential control. Memory remains constrained; no guarantee against browser OOM.


## D-04.1 — Decoder CPU overhead and tensor residency evidence (candidate)

D-03 FIX real-device baseline, build 2da21b3: 482.313 s end-to-end, 449.689 s ASR, 365.453 s Speakers (overlapping), 30/30 windows, 4317 decoder calls, 58 encoder calls. Decoder forward 351.294 s, recorded ONNX session 350.704 s, timestamp processor 8.901 s, between-forward gap 49.185 s (not an additive decomposition of job time). 59 valid speaker turns, 221/225 labeled. CPU KV logical bytes were zero in sampled window peaks despite CPU output counts; do not treat counts as transfer volume. GPU encoder output count was zero. Existing encoder-gpu experiment remains opt-in: no automatic provider/output-placement or cache disposal change. Standalone WASM remains single-threaded; no claims about actual GPU execution or physical allocations.

Enable existing reference-equivalence-tested timestamp fast path by default for Small/WebGPU/Max, with explicit #timestamp-fast=0 as exact policy control; #timestamp-fast=1 retains previous experimental override, auxiliary workers excluded. Skip masked -Infinity exponentials without changing finite Float32 rounding, token masks or model configuration. This targets CPU allocation/work and competition with Speakers, not ONNX kernel latency; gains must be measured and cannot be inferred as a major speedup. Memory profiling reports peak empty/nonempty CPU KV tensor counts and logical encoder output bytes by location, with unavailable values null. No tensor data download, no new model, no additional workers, no change to D-03 overlap/recovery/quality/checkpoint semantics.

Acceptance: run standard local BAT, same fresh test recording, Small/ru/Max/Speakers, active tab, #memory-profile=1, compare with #memory-profile=1&timestamp-fast=0 on the same build. Check timestampFastCalls, timestampMs, ONNX session time, decoder call count, encoder residency fields, overlap, end-to-end and final quality; compare actual transcript/turn output locally. Repeat runs before attributing gain; external memory collector off for speed comparison. Separate optional encoder residency trial #memory-profile=1&encoder-gpu=1 only after the control; verify GPU encoder outputs actually appear, preserve quality and compare memory, then revert flag on failure. Never combine with encoder-capture. D-04.2 will use measured evidence to decide whether to promote encoder residency, investigate decoder session/cache behavior and reduce shared resource contention. No package source inspection of installed pinned dependency possible in connector environment; no speculative KV disposal or output-location forcing. Local mandatory gates and real-device acceptance NOT TESTED; no Actions dispatch.


## D-04 FULL — consolidated compute candidate (local gates pending)

The user requested one implementation package and one hardware acceptance run rather than separate releases for D-04.2–D-04.7. Base: 517b3ebaee70cd1bb57973bcd7c1bc385b81d53d (D-04.1). On that build the 30-window file finished in 580.40 s (ASR 501.75 s, Speakers 531.60 s, overlapping), with 4317 decoder calls, 58 encoder calls, 4317 fast timestamp calls, 30/30 windows and no ASR retry. Prior D-03 FIX baseline was 482.31 s. Run conditions differed; the timestamp change has no established causal speed effect. Actual last 30 memory observations: CPU KV nonempty=0; encoder CPU output=4,608,000 logical bytes, GPU KV peak=110,813,184 logical bytes. No change to model IDs, quantization, window ownership, model quality thresholds, outer queue, PCM gate, recovery ledger or existing overlap conditions.

The public upstream engine source shows a second chunking option in the ASR pipeline, sequential segmentation before embedding, contiguous embedding windows of 3 s at 1 s stride, and deterministic average-linkage clustering. The installed pinned JS distribution is checked at local test/build by unique transform anchors. New worker build transform is applied after the existing checksum-verified engine preparation; it does not edit node_modules on disk or change dependencies.

Default changes: lazy Speakers model lifetime (load segmentation and its processor first, dispose segmentation before first embedding initialization; do not load embedding model if no speech), release owned/materialized CPU input/output tensors after copying required results, memoize unchanged cluster-pair distances while keeping original summation and deterministic tie-breaking. These reduce model co-residency and repeated host work; OS/ORT memory reclamation and speedup require hardware evidence. No speculative Whisper KV disposal.

One combined opt-in #memory-profile=1&compute-trial=1 enables the additional experiments for Small/WebGPU/Max: remove inner stride for inputs no longer than the engine's 30 s limit while preserving the original host 30 s / 25 s step; request existing GPU encoder output experiment (not graph capture); trial two equal-shape embedding windows per model call in the auxiliary Speakers worker, without a second embedding model. Batch only proceeds after exact equality with two independent reference vectors on the calibration pair; shape/dtype/size/ONNX failure or mismatch disables batches for that pass and reuses the original single-window route. Exact parity on the calibration pair does not prove all subsequent output quality; compare locally with previous transcript/turns. Only CPU float32 inputs, bounded two-window batch, no GPU readback, no new model copies. Isolated origin may configure two WASM threads for this auxiliary trial; file:// stays single-threaded. Sequential speaker fallback does not request the batch trial. Raw ASR/diarization trial artifacts use a distinct lookup key, except pinned word-speaker mode. Existing durable committed segments are never deleted or replayed simply because a flag changes.

Hardware acceptance: run the existing local BAT once; open a fresh standalone tab with #memory-profile=1&compute-trial=1, same test audio, Small/ru/Max/Speakers, keep tab visible and close unnecessary apps. Do not combine with encoder-capture. Export app JSON; external memory collector is optional, not needed for this speed acceptance. Compare end-to-end, 30 committed windows, text/timestamps/turn quality, encoder/decoder calls, actual GPU output count, overlap and speaker-batch fields (attempts, accepted incl. calibration, fallbacks, single calls, milliseconds). A fallback or zero actual GPU output is not proof of optimization. If quality or stability deteriorates, remove compute-trial flag and use normal mode; do not delete stored jobs. Existing bounded recovery applies; OOM may terminate the browser before a fallback, and one trial cannot establish sustained speed. New tests check the installed engine transform syntax, unsupported anchors, clustering equivalence and batch parity/fallback. Full mandatory local gates NOT TESTED in connector environment; installed dependency unavailable here. No Actions dispatch, no merge. Real ONNX kernel redesign, additional standalone WASM threads or extra Whisper instances remain outside this candidate until justified by evidence.


## D-04 FIX — automatic compute trials and observable fallbacks

Base 8a5cd7862b820d2adf18b00c274f0bd93c8e5ecc (D-04 FULL merged locally). Real-device acceptance log: 561.248 s total, 534.646 s Whisper, 503.645 s Speakers (overlapping), 30/30 windows, 58 encoder calls, 4317 decoder calls, 0 GPU encoder outputs, no speaker-batch event. The previous trial flag's presence cannot be established from that log. The 58 encoder calls alone do not prove duplicate audio chunking: count actual engine ASR pipeline calls and model generate calls separately. Public upstream Transformers ASR source describes chunk_length_s=0 as no inner chunking; the pinned installed distribution is not available in the connector environment.

Max mode now requests D-04 compute trials automatically (compute-trial=0 is a control; old compute-trial=1 still works in Max). For Small/WebGPU only, <=30 s requests set chunk_length_s=0, preserving the outer 30 s/25 s window plan and timestamps/language/task. No change to other models or backends. New raw checkpoint trial contract d04-compute-fix-v2 separates experimental results; no deletion/replay of durable committed segments; existing pinned word-speaker contract retained. Explicit encoder-gpu / encoder-capture diagnostic switches remain separate overrides. The existing bounded ASR recovery disables D-04 trials in that manager for the remaining page session; never add a new ASR retry budget. Quality gates still block malformed output; numerical output equivalence of the no-chunk path is NOT established by synthetic tests.

GPU residency: apply preferredOutputLocation to the Whisper WebGPU encoder only, merge existing location map and insert at the final session options boundary when its unique anchor is present; recognize supported distribution and source paths. An unknown anchor leaves the original library route. Worker acknowledges actual option placement; if the fresh initialization fails after acknowledgement or falls back to another provider, retire the session and perform one baseline initialization, without auto-trials. No fallback after cancellation or blocked retirement; existing provider preference is retained. Warm ready sessions are not rebuilt solely to enable an experiment. Option application is not proof of actual GPU output residency. Native WebGPU compatibility, quality and elapsed time remain to be verified.

Speakers: the admitted independent auxiliary worker inherits the automatic trial decision, even though its own resource policy is not Max. No change to D-03 admission, FFmpeg or overlap scheduling. File:// remains single-threaded; on isolated origin the pre-existing two-thread upper bound is respected. Batch size two, single embedding model, original calibration pair and exact-comparison/fallback logic. New always-exported speakerOptimization.lastPass.compute distinguishes requested, attached, attempts, accepted (includes calibration), fallbacks, calibrations, singleCalls and timing fields. fallbackReason=0 none observed, 1 processor/input/shape, 2 model/output failure, 3 exact-vector mismatch. Counters describe the trial path, not all original single-window calls when no trial was requested. Absence of the compute record means unavailable evidence, not success. Existing sequential fallback uses the baseline route. No additional speaker model copy.

ASR engineMetrics and engineWindows export singleChunkRequested, singleChunkApplied, asrPipelineCalls, generateCalls, encoderGpuRequested, encoderGpuOptionApplied and encoderGpuInitFallbacks. Requested/applied GPU counts describe sampled windows with that session state, not independent session creation counts; gpuEncoderOutputs remains actual reported tensor location. Init fallback count is carried into the next available successful ASR sample. Unknown counters remain null; none is GPU kernel time.

Added pure policy/validation regressions, actual installed engine transform option/syntax regression, synthetic final encoder-options regression, report aggregation and speaker fallback-reason checks. Mandatory local npm ci/typecheck/lint/Vitest/build/Playwright and real-device acceptance NOT TESTED in connector environment. Run standard local BAT once; use normal standalone launch, Max/Small/ru/Speakers, fresh same test audio. #memory-profile=1 is optional for additional memory evidence, compute-trial=1 no longer required. Export the normal diagnostic JSON; no separate measurement-only run requested. Compare 30/30, output quality, overlap, actual pipeline/generate/encoder counts, gpuEncoderOutputs, speaker compute record and elapsed time. Keep tab visible where feasible. If degraded, use #compute-trial=0 (without explicit encoder overrides); do not clear saved jobs. No Actions dispatch or merge by connector.

## Счётчик Time codes

Time codes показывает сохранённые фрагменты и оценку общего числа по длительности уже сохранённого аудио. После фиксации всех окон отображается точный итог.

## Возврат WebGPU после WASM

После повторного распознавания проблемного окна на WASM приложение один раз за запуск пробует восстановить WebGPU. Инициализация начинается после сохранения окна и применяется к следующим окнам.

## Параллельное восстановление окна Whisper

WebGPU имеет минутный предел активной вкладки на окно. При переходе окна на WASM отдельный Worker восстанавливает его, пока WebGPU обрабатывает одно следующее окно. Готовый результат применяется только после сохранения предыдущего окна.

### Local MP3 recovery
Both FFmpeg workers can index untagged MPEG-1 Layer III streams, join independently decodable runs and omit an incomplete trailing frame without modifying the source. The streaming worker reads bounded slices with preroll and renews its WASM instance after 32 reads. A WASM trap allows one fresh-instance retry. Strict decoding and exact window length checks remain enabled.

### Streaming speaker assignment
When requested, streaming jobs now run one global Pyannote and WeSpeaker pass after the ASR checkpoint. The speaker worker requests at most 30 seconds per message via a dedicated MessageChannel. The pinned engine patch awaits segmentation and embedding slices, keeping the full recording out of the PCM buffer. Existing completed streams with speakers requested and no speaker rows can run only the speaker pass. The WebGPU timeout message now distinguishes the 60-second foreground budget from idle detection.

### Local ASR recovery queue and Whisper Base
The normal WebGPU path now hands transient failures to a bounded recovery queue. One WASM worker handles the current window while the main worker can process eight future windows. Each completed window is saved independently. The append-only transcript advances in order. The new optional job field requires no IndexedDB version change. Legacy jobs retain the original decoder, model and committed prefix.

The new-job picker and cache probes use multilingual Whisper Base in place of Tiny. Small remains the default. The engine already defines Base, so its backend and dtype configuration is unchanged. Existing Tiny jobs can still address their original repository.

### Whisper Base download
Selecting uncached Base in an idle tab starts preparation immediately. Manual preparation waits for the processing lock and can be cancelled. Transient GET failures for Base on Hugging Face allow one additional request. The existing profile checks still determine cache readiness.

## Media import and recording enhancement

Local media import accepts audio and video up to 1 GiB. FFmpeg prioritizes the default audio track and preserves leading gaps on the container clock. Whisper receives a private copy with optional per-window noise reduction. Off is the default. Auto attenuates background noise and low-frequency rumble. Max adds level balancing and isolated click reduction. These are local PCM filters, with no second FFmpeg instance. Speaker analysis uses the original samples. Waiting jobs can override the captured mode before processing starts.

Public Google Drive files use Drive API v3. Paste a file link, select Add file and supply a Drive API key on first use in the tab. The key stays in component memory. Downloads use browser Blob storage and the normal local import queue.

## GigaAM RNN-T

Experimental v4 and Multilingual v2 share the existing job queue and use an independent worker-side ONNX decoder. Each job keeps its ASR model ID. Checkpoint keys distinguish GigaAM from Whisper. The new iscribe-gigaam-1 database stores verified model files in 8 MiB blocks with a completion marker per file. Existing job stores and Whisper cache keys are unchanged.

Each ASR card has a confirmed, model-specific cache removal action. It also removes partial downloads. The active local session is released before deletion.

GigaAM TXT downloads group word timings into phrases at export, including previously saved jobs. Whisper formatting and stored timings are unchanged.

## Настройки вкладки

В новой вкладке выбрана GigaAM v4 RNN-T, диагностика выключена. При F5 восстанавливаются выбранная модель и тумблер логирования. Параметры существующих заданий не меняются.

## GigaAM v4 RNN-T · WebGPU

GPU включён по умолчанию для энкодера v4. Декодер и joint работают через WASM. Смена устройства перезапускает активную модель в простое. При F5 сохраняется выбор.

## Восстановление окон GigaAM v4

При выборе GPU GigaAM v4 повторяет запуск WebGPU после сохранения окна на WASM. При сбое окна отдельный WASM Worker обрабатывает его параллельно с последующими окнами WebGPU. Строка записи показывает номера одновременно обрабатываемых окон.

## Параллельное распознавание GigaAM v4

В «Средней» и «Максимальной» GigaAM v4 распределяет окна между двумя однопоточными WASM Worker и WebGPU. Ручной CPU оставляет два CPU Worker. Нужен кэш весов. Дополнительные сессии открываются последовательно и освобождаются перед разделением говорящих. Порядок текста задают границы окон, а не время завершения.

## Индикация окон

Активные окна GigaAM v4 показаны строкой между прогрессом распознавания и таймкодами. При смене окон строка остаётся на месте. Статус Speakers отличает ожидание от повторного распознавания.

- Auto v7.5 installs each verified fast-forwardable main after push and reuses that result within the run.

- Reload restores a stalled queue entry when its saved checkpoint proves the pending window completed. GigaAM keeps the windows row visible between dispatches.

- Auto v7.7 previews local and GitHub main, eligible PRs and the ordered merge plan before CI. The plan refreshes after each integration.

- Auto v7.9 shows the active, pending and completed steps of the local CI and HTML installation route. Routine Git output goes to the local log.

## GIGAAM-WINDOWS-UI — постоянная индикация окон (candidate)
Строка «Окна» отображается для обеих моделей GigaAM, включая Multilingual v2, между GigaAM и Time codes. Источник — существующие activeWindows; разделитель — ` · `, пустое состояние — `—`. CPU/GPU-конвейер не изменён. PR #139 сохранился в main, но ограничивал показ моделью RNN-T. Полная локальная приёмка и реальное устройство остаются обязательными.

## Current PERF-07 adaptive budgets
- Preserve eco/medium/max selection and the primary ASR lane. Existing model, CPU-capacity, cache and device-memory admission remains the upper bound. A device-memory hint is not free RAM.
- Sample the optional Chromium main-thread JS heap ratio at scheduling boundaries, not in a polling loop. A ratio >= 0.90 or an explicit allocation failure locks out optional ASR CPU lanes, speculative PCM scheduling and new overlapping speaker work for the current job. Existing speculative PCM is consumed without adding new slots; admitted inference drains through existing checkpoint barriers. A constrained recovery uses the primary WASM session rather than staging a second model. No new retries or checkpoint/schema changes. Mode changes do not clear a restriction; a fresh run resets it and observes resources again.
- If heap metrics are missing or invalid, report unknown and retain existing conservative capacity policy. Heap metrics exclude Worker/WASM/GPU memory; no claim of OS RAM/VRAM usage or automatic detection of 90% system RAM. Explicit allocation errors supply an independent signal. Existing worker failure recovery caps remain unchanged.
- Expose the bounded reason, most recent valid heap ratio and peak known ratio in resource diagnostics. Local CI and actual hardware pressure/throughput acceptance are NOT TESTED by the assistant; run the default BAT before integrating. No GitHub Actions dispatch.

## PERF-07.1 — two logical GPU lanes under ResourceManager
- Eco keeps one CPU and one GPU lane where eligible. Medium and max target two CPU and two GPU ASR Worker sessions, not four physical processors. The CPU/GPU lane budget is owned by ResourceManager and uses the same fast-mode capacity gates. Only max is eligible for the existing high-performance/discrete-adapter preference. No performance comparison added; no claim that browser-reported preference proves a physical adapter.
- The second GPU worker requests the primary's selected power preference, initializes from the existing model cache and owns its own device/session and watchdog. No separate adapter benchmark for the second Worker. The two GPU windows have separate lane IDs and appear in the existing GigaAM row and diagnostics.
- Eligibility requires a ready explicit primary GPU device, suitable model, at least four logical processors, and a memory capacity hint of at least 8 GiB (existing stronger 16 GiB guard for Large v3). Missing or capped capacity is not proof of available RAM/VRAM; Large v3 can remain single-lane in Chromium. The target is not a guaranteed concurrency level. Known heap pressure, allocation failure and recovery caps reduce optional admission. Multilingual v2 remains CPU-only.
- Secondary GPU init failure retires only that worker; recoverable inference failure drains in-flight work and reuses the existing durable recovery queue. Primary GPU failure retains existing fallback. No checkpoint schema or retry limit changes. Do not equate logical sessions with simultaneous physical adapters or guaranteed GPU utilization.
- Regression tests cover the manager budgets, four independent windows, ordered durable publication, second-GPU initialization failure, and the GigaAM label. Local CI and hardware acceptance NOT TESTED by the assistant. No Actions dispatch.

## Current PERF-08 — acceptance reporting
The existing diagnostic export now records observed simultaneous logical CPU/GPU windows, independently of peak initialized GPU sessions. A dependency-free local aggregator creates a 5-model × 3-mode matrix and per-observation CSV from existing diagnostics v1/v2. No performance ranking or hardware PASS; prior unobserved metrics remain unknown, mixed modes are excluded. See [protocol](performance/PERF-08-ACCEPTANCE.md). Local CI and actual hardware trials remain NOT TESTED.


## RM-01–03 — pooled ASR optimization (candidate)
Shared CPU/GPU pool now prepares one validated PCM window while inference runs, consumes it through the existing durable reservation, and records PCM wait and actual auxiliary lane. ResourceManager controls lookahead admission and orders simultaneously free lanes using measured duration per PCM second; no lane-count increase or speaker change.

Idle auxiliary model sessions are retired at the pool tail when no more fresh windows remain, while preserving a CPU for a possible in-flight GPU retry. The primary is never retired by this rule.


## RM-04.1 — GigaAM phase observability (candidate)
Diagnostic-only per-window numeric phase breakdown (Mel, encoder, frame copy, predictor, Joint, argmax, formatting), call counts and tensor element counts; plan in docs/performance/RM-GPU-ARCHITECTURE.md. No changes to DFT, models, lane admission or algorithm.


## RM-04.2 — opt-in GigaAM WebGPU compatibility probe (candidate)
Isolated cache-only synthetic probe before ordinary primary GigaAM v4 initialization (`#giga-gpu-probe=1`, fresh tab). Encoder/decoder/Joint graph execution with fallback disabled requested before ordinary WebGPU retry; tensor output location, GPU frame extraction, recurrent state/vector, GPU input chaining and WGSL argmax/readback equality. No production graph or lane change.

## RM-04.3 — GPU-resident GigaAM v4 RNNT (candidate)
WebGPU v4 workers request resident encoder output, GPU predictor state/vector and Joint logits, transpose encoder frames once on-device, reuse buffers and read only the selected token ID per greedy step. Two real-window CPU reference comparisons protect token/frame equivalence; the second comparison rejects a materially slower resident path. CPU lanes, other models, scheduling and speakers unchanged. Export rnntPath, residentFallback and paired timings; hardware speed/quality acceptance remains pending.

## RM-04.7 — Encoder precision and lane comparison (candidate)
RM-04.3 real-device result: resident RNNT ~11.62 s vs CPU ~0.91 s over four paired windows; both lanes rejected it. CPU RNNT is now default, with prior experimental route retained only for `#giga-rnnt=gpu` (INT8). `#giga-encoder=fp16` requests the same-provider pinned 473611549-byte SHA-256-verified FP16 encoder only on GigaAM v4 WebGPU lanes, with short shape/finite-value preflight and INT8 fallback on download/init failure. CPU lanes stay INT8. `#giga-gpu-lanes=1` caps auxiliary GPU at zero; `=2` keeps existing adaptive admission. FP16 defaults to one GPU lane unless explicitly two. No changes to other models/speakers. Fresh tab and fresh job per experiment; compare actual per-window precision, text/timecodes and wall time.

## RM-04.8 — single reference pair (candidate)
Supersedes RM-04.7 manual precision/lane trials. GigaAM v4 normal launch uses the existing INT8 Encoder and CPU RNNT; the Resource Manager admits at most one auxiliary WASM worker next to primary WebGPU, preserving memory restrictions and CPU-only fallback. All three performance modes share this temporary reference-pair ceiling; other models and their policies remain unchanged. URL precision/lane/RNNT selectors are no longer consumed. FP16/resident experimental code and cache metadata are parked, not selected in normal launch. Use ordinary dist/iScribe.html, fresh job, compare window timings and final correctness.

## RM-04.9 — stabilize 2+2 and extend ONNX boundary telemetry (candidate)
Restore the verified pre-reference-pair admission policy: in medium/max up to 2 CPU + 2 GPU logical lanes when the existing device/health policy permits; eco 1+1. Keep the standard INT8 Encoder and CPU RNNT route, no URL precision/lane trials. Add bounded per-window encoder input construction, exact run promise elapsed, input/output disposal, CPU data access, output location and logical byte count. When logging is active, take one warmed GPU sample per Worker: request ORT callback, collect bounded kernel types/raw durations, and time a bounded queue fence after run; distinguish observed/no-events/unsupported/setup errors and fence outcome. No extra fence on normal windows. Stable path and all other models unchanged. Real-device acceptance pending.
