# Test matrix

The FIFO reload scenario checks the ten-second button fill, automatic checkpoint continuation, single-line controls and numbered completed rows. A saved pause requires a click.

Chromium checks JS by default and explicit Rust selection. Chromium acceptance covers automatic enqueue on selection and drop, FIFO continuation, stop and delete states, three TXT variants and the opt-in diagnostics dialog. Model inference uses fixtures.

Updater acceptance covers a launch with an empty release inventory. `Auto` synchronizes `main`, selects `LocalMain`, runs TypeScript, lint, Vitest, both Chromium suites and release checks, and installs the HTML for the exact checked revision. The PowerShell harness exercises the release-candidate and local CI gates.

Audio row UI tests cover estimated and final fragment percentages including trailing silence, WebGPU and WASM labels, numbering outside the queue, pause, resume, priority and removal.

Live worker tests cover overlapping WASM and WebGPU windows, individual completion and cancellation, the Whisper label during recovery, and a deferred speaker reason.

Decoder telemetry fixtures check CPU, GPU and empty KV tensors without reading their content. Actual WebGPU transfer and timing verification requires device diagnostics.

Coverage includes a hidden-tab wall deadline despite heartbeats and a speaker pass interrupted by ASR recovery, restarted before the next ordinary WebGPU window under its existing reservation.

TXT naming tests cover earliest embedded WAV metadata dates, invalid date fallback, existing date prefixes and the incomplete recording suffix.

JobRow tests verify that recognition retains all four progress rows when no ASR window is in flight.

## Short Whisper tail and worker recovery

The seek fixture covers a zero advance with 160 ms remaining, reuse of left audio context, exclusion of previously accepted segments and padding outside the real window. The model card fixture covers cached recovery status.

## Whisper seek recovery

Whisper seek fixtures run the patched browser function with controlled token sequences. Coverage includes ordinary output, a zero advance after a committed prefix, repeated tiny advances, overlapping recovery slices and an unusable fallback interval.

## Unified diagnostics

Diagnostics tests cover multiple jobs, event order, anonymous recording links, toggle persistence, transcript progress with logging disabled, download after pause and resume without event backfill. The mobile panel has no recording selector.

## Unified streaming and CPU speakers

Windowed-only coverage includes the 512 MiB boundary, a short WAV through real FFmpeg with simulated model calls and MessageChannel reads, Base and Small overlap across rotation, ASR read priority, one-way legacy resume, CPU progress, queue expansion and stall recovery. Production hardware acceptance with actual WebGPU and simultaneous speaker models remains pending.

## Whisper Base optimization parity

Base and Small share parameterized tests for timestamp routing, the 480000-sample WebGPU boundary, WASM and opt-out behavior, and speaker overlap after validated frame recovery. Hardware check pending. Compare identical fresh Base jobs with and without #compute-trial=0&timestamp-fast=0&speaker-overlap=0. Check elapsed time, transcript, timestamps, recoveries, gpuEncoderOutputs, timestampFastCalls and singleChunkApplied.

Medium / Max parity covers adaptive prefetch, recovery caps, checkpointed WebGPU restart and concurrent speaker processing with synthetic inputs. Real hardware throughput and GPU utilization remain NOT TESTED.

## RUST-CLUSTER experimental gates (2026-12-19)

| Gate | Expected result | Status |
| --- | --- | --- |
| CLUSTER-1 | Exact labels vs pinned optimized JS on empty, zero, tied, threshold, randomized and sampled/centroid synthetic inputs | PASS — Vitest |
| CLUSTER-2 | Actual Rust WASM instantiates in Chromium; 501 synthetic vectors match JS; switch defaults to RUST and toggles | Playwright |
| CLUSTER-3 | Rust failure uses old JS and reports actual backend and both attempt timings | PASS — simulated failure unit test |
| CLUSTER-4 | New jobs use default RUST; JS can be selected on speaker retry while preserving saved ASR | Mocked model Playwright |
| CLUSTER-5 | Synthetic comparison of 1200 x 256 vectors, sample cap 400, five repetitions: median JS ~359 ms, Rust ~57 ms including instantiation/copy | PASS — local Node, not end-to-end benchmark; no universal speedup claim |
| CLUSTER-6 | Standalone/web builds and package-integrity checks; inline WASM needs no extra fetch | PASS — local builds/preflight |
| CLUSTER-REGRESSION | npm ci, typecheck, lint, Vitest (453 passed / 1 skipped), Playwright (20 E2E + 6 offline), both builds | PASS — local environment |
| CLUSTER-7 | Real recording: same speakers/turns, diagnostics and timing in both variants, on target Windows/VDI device | NOT TESTED |

PASS means an observed execution, not merely code presence. NOT TESTED is the initial status for hardware tests below.

| Gate | Test | Expected result | Status |
| --- | --- | --- | --- |
| CI-1 | npm ci, typecheck, lint, Vitest, build | All commands succeed on current SHA | NOT TESTED on PR-22 |
| AUDIO-2B | Import a >128 MiB WAV, commit one window, reload and continue | Bounded decode with the original checkpoint and absolute timestamps | Automated in Playwright |
| PROGRESS-UI | Pause with an active window after two checkpoints | Active window, saved timecodes, model label and animated meter appear in the audio row | Automated in Playwright |
| QUEUE-UI | Queue recordings in a different order, remove a waiting slot and request speaker preload | Rows follow FIFO, cancel preserves checkpoints, finished records move down, and preload starts after the active job | Automated in Playwright |
| DIAG-UI | Open Diagnostics below the ML status bar | Hardware acceptance, record log, PCM controls and JSON exports are available there | Automated in Playwright |
| COLAB-UI | Drive link, demo job failure, reload, retry and TXT | Simulated FIFO, durable browser state and idle shutdown | Automated in Playwright |
| DIST-1 | Open the single HTML via `file://` in Chromium | UI renders and the embedded Worker reaches ONNX parsing using a deliberately invalid model | Automated in Playwright |
| CI-2 | Playwright browser acceptance with deterministic ML stub | Reload, checkpoint, TXT exports pass | NOT TESTED on PR-22 |
| DIAG-1 | Structured event journal and JSON export | Sanitized event log survives checkpoints; no filename/audio/transcript | NOT TESTED on PR-22 |
| AUDIO-1 | Decoded PCM integrity and standalone inspection | Reject NaN/Infinity, preserve checkpoints, no Whisper started | NOT TESTED on PR-23 |
| AUDIO-2 | 871s window boundaries | Exactly 35 windows, stable midpoint ownership | NOT TESTED on PR-23 |
| AUDIO-3 | Browser MP3 decoder errors | Decoder failure stops processing before ASR | NOT TESTED on PR-23 |
| ENGINE-1 | Model initialization inactivity timeout | Worker discarded and model can be retried | NOT TESTED on PR-24 |
| ENGINE-2 | Speaker preload and diarization inactivity | Worker cleaned up; saved TXT kept | NOT TESTED on PR-24 |
| ENGINE-3 | WebGPU attempt lost before retry | Actual prior backend retained; recovery requires WASM | NOT TESTED on PR-24 |
| STORAGE-1 | Append-only ASR chunks + metadata | No duplicate stored segments or whole-transcript rewrite per window | NOT TESTED on PR-25 |
| STORAGE-2 | Lazy upgrade from v1 to v2 | Old text/audio survive, one transaction per migration and checkpoint | NOT TESTED on PR-25 |
| STORAGE-3 | Failure rollback | Earlier durable checkpoint and text unchanged after failed write | NOT TESTED on PR-25 |
| MEMORY-1 | PCM memory reuse and speaker transfer | 16 kHz mono does not duplicate PCM; speaker buffer transferred or safely cloned | NOT TESTED on PR-25 |
| OFFLINE-1 | Production shell with ONNX runtime | Load online, disconnect, reload and recover saved job in Chromium | NOT TESTED on PR-26 |
| OFFLINE-2 | Model q8 WASM profile | GPU-only cache must NOT satisfy WASM fallback readiness | NOT TESTED on PR-26 |
| OFFLINE-3 | Model fetch offline | Exact cached response, missing file failure, Range safety | NOT TESTED on PR-26 |
| QUEUE-1 | Durable FIFO across reload | Pending jobs retain stored position, first interrupted job keeps checkpoint | NOT TESTED on PR-27 |
| QUEUE-2 | Resume restored queue | One click processes pending jobs in order, no duplicate ASR | NOT TESTED on PR-27 |
| QUEUE-3 | Cross-tab lock denial | No inference; queued entries remain available to retry | NOT TESTED on PR-27 |
| SPEAKER-1 | Mixed valid/malformed/overlapping speaker intervals | Count rejected intervals, union duplicates and avoid over-weighting one speaker | NOT TESTED on PR-28 |
| SPEAKER-2 | Edge gaps and near speaker ties | Only bounded 80 ms / 250 ms edge recovery; unknown remains unknown | NOT TESTED on PR-28 |
| SPEAKER-3 | Partial speakers and retry | Redacted reason counts saved; TXT survives; no repeat ASR on retry | NOT TESTED on PR-28 |
| BENCH-1 | Synthetic 871s + 35 ASR windows | Window times, unique committed 871s, correct RTF and p95 | NOT TESTED on PR-29 |
| BENCH-2 | Checkpoint timing and resume | Durable cumulative measurements, no duplicated windows after refresh | NOT TESTED on PR-29 |
| BENCH-3 | Local benchmark JSON export | Numeric measurements with no filename, speech text or exception strings | NOT TESTED on PR-29 |
| HW-EVIDENCE-1 | Browser and IndexedDB hardware evidence | Safely cross-check stored audio/text/checkpoints and export redacted JSON | NOT TESTED on PR-30 |
| HW-EVIDENCE-2 | Synthetic CI anti-false-pass | All seven gates always stay NOT TESTED, even with synthetic complete 35-window output | NOT TESTED on PR-30 |
| UI-1 | Compact file controls | Three TXT formats visible; secondary tools accessible via details on desktop and narrow screen | NOT TESTED on PR-31 |
| RELEASE-1 | Static package preflight | Compiled JS/CSS/ONNX-WASM, SW, licenses, relative entrypoint; no synthetic harness | NOT TESTED on PR-31 |
| HW-1 | Real Whisper Small, ru, 14:31 MP3 | 35 windows complete; TXT export | NOT TESTED |
| HW-2 | Reload after two committed windows | Resume without duplicate text | NOT TESTED |
| HW-3 | Real GPU error and WASM fallback | Bounded retry, truthful backend | NOT TESTED |
| HW-4 | Offline reload with cached weights/runtime | ASR succeeds without network | NOT TESTED |
| HW-5 | Diarization on reference audio | Measured coverage and speaker quality | NOT TESTED |
| HW-6 | Memory and long-audio 30/60 minutes | No uncontrolled growth or lost checkpoints | NOT TESTED |

For earlier *automated* gates, the historical `NOT TESTED on PR-n` text above was the matrix's initial state, not the latest observed result. Source-of-truth CI links for passed PR-22–30 are in [PROJECT_STATUS.md](PROJECT_STATUS.md). Each result validates mocked or synthetic ML behavior and must not be promoted to a hardware PASS.

For each real-device run record commit SHA, OS/browser, GPU/RAM, model/backend, audio length, checkpoint, duration, logs (redacted), outcome and reproducibility. Keep personal audio out of GitHub.


## Streaming recovery — PR-07
| Gate | Expected | Status at PR creation |
| --- | --- | --- |
| STR-1 | PR-06 integrated typecheck/lint/Vitest | PASS, 161/161, run 45803738028 |
| STR-2 | PR-07 exact SHA typecheck/lint/Vitest | Pending CI |
| STR-3 | Real Chromium WAV window 41 whole/split, durable JSON, no ML | Pending CI |
| STR-4 | Real 48→16 kHz resampling and split PCM comparison | Pending CI |
| STR-5 | Standalone/web builds, release preflight, offline browser tests | Pending CI |
| HW-S1–6 | Real original MP3/Whisper Small and resource measurements | NOT TESTED |
See [acceptance protocol](STREAM_RECOVERY_ACCEPTANCE.md) for procedures and criteria.

## PERF-01

| Gate | Expected | Status |
| --- | --- | --- |
| PERF-01-U | Bounded aggregate timings, backend counters, privacy and null unavailable fields | NOT TESTED |
| PERF-01-R | Runner persists observations across existing checkpoints | NOT TESTED |
| PERF-01-H | Real recording and external CPU/GPU/RAM profiling | NOT TESTED |

## PERF-02

| Gate | Expected | Status |
| --- | --- | --- |
| PERF-02-U | Persistent profile, conservative targets, cancellable pacing and recovery cap | NOT TESTED |
| PERF-02-R | Mode switch only at next window; previous checkpoints remain intact | NOT TESTED |
| PERF-02-H | Real-device mode comparison | NOT TESTED |

## PERF-03

| Gate | Expected | Status |
| --- | --- | --- |
| PERF-03-U | Strict provider requests, no disguised fallback, cached choice expiry and invalidation | NOT TESTED |
| PERF-03-H | Same real speech fragment on supported providers; compare time and quality externally | NOT TESTED |

## PERF-04

| Gate | Expected | Status |
| --- | --- | --- |
| PERF-04-U | Thread target clamp, acknowledgement, session reuse/refresh and cache scoping | NOT TESTED |
| PERF-04-B | Loopback COOP/COEP and shared memory in page and Worker | NOT TESTED |
| PERF-04-H | Real ASR performance, memory and quality at 1/2/4/6/8 threads on compatible hardware | NOT TESTED |

## PERF-05

| Gate | Expected | Status |
| --- | --- | --- |
| PERF-05-U | Bounded sequential producer, FIFO, cancellation and backpressure | NOT TESTED |
| PERF-05-R | Overlap, exactly-once commits, deferred decoder recovery | NOT TESTED |
| PERF-05-H | Same long recording, compare RTF, memory, failures and text | NOT TESTED |

## PERF-06

| Gate | Expected | Status |
| --- | --- | --- |
| PERF-06-U | Direct mixing/resampling, detached buffer rejection, transfer scope, idle release | NOT TESTED |
| PERF-06-R | Reuse during ASR and intact checkpoints; existing recovery regression | NOT TESTED |
| PERF-06-H | Actual peak RAM/VRAM and sample accuracy during long recordings/queue | NOT TESTED |

## PERF-07

| Gate | Expected | Status |
| --- | --- | --- |
| PERF-07-U | Trace flush decision and stage-aware UI progress limiter | NOT TESTED |
| PERF-07-R | Sequential streaming commits and trace persist after coalescing | NOT TESTED |
| PERF-07-H | Actual transaction latency, React render cost, RTF on real device | NOT TESTED |

## PERF-08

| Gate | Expected | Status |
| --- | --- | --- |
| PERF-08-U | Index candidates, preserved labels/thresholds, milestone reporting and configuration ordering | NOT TESTED |
| PERF-08-H | Real Pyannote/WeSpeaker output, thread comparison, memory and speaker accuracy | NOT TESTED |

## PERF-09

| Gate | Expected | Status |
| --- | --- | --- |
| PERF-09-U | Validate input, reject incomparable/resumed runs, median and privacy | NOT TESTED |
| PERF-09-R | Combined hardware/benchmark export with first run context | NOT TESTED |
| PERF-09-H | T01–T10 real device and external quality/resource observations | NOT TESTED |

## PERF-10 release candidate
The initial PERF-01–09 NOT TESTED entries above describe status at creation; see exact-head automated run IDs in [PERF-10](performance/PERF-10.md). PERF-01–08 have passed; PERF-09 selectors corrected, rerun required. Final candidate full CI must pass before source integration. Hardware entries remain NOT TESTED. New comparison browser test imports synthetic independent reports, tests median, duplicate protection and redaction. No genuine ML performance claim.

## GPU-08

| Gate | Expected | Status |
| --- | --- | --- |
| GPU-08-U | Legacy reports omit unavailable early lead; new reports round observations | NOT TESTED (Vitest added) |
| GPU-08-R | Next PCM read begins while metadata write is pending, no ASR before write, exactly-once FIFO commits | NOT TESTED (Vitest added) |
| GPU-08-H | Same long recording and mode before/after, RTF, waitMs, resource pressure, unchanged transcript and recovery | NOT TESTED |

## GPU-09

| Gate | Expected | Status |
| --- | --- | --- |
| GPU-09-U | Three ready observations trigger one-window trial; two meaningful misses restore two; invalid observations rejected; ceiling unchanged | 12 isolated helper assertions PASS; Vitest NOT TESTED |
| GPU-09-R | Manager preserves selected mode, threads, pacing, recovery cap, and report compatibility | NOT TESTED (Vitest added) |
| GPU-09-H | Compare real long recordings, wait time, RTF, memory pressure and quality across profiles; verify no material regression | NOT TESTED |

- Local CI v7: Windows Vitest invokes the offline PowerShell suite for manifest binding, stale/duplicate manifests, excluded draft/experimental PRs, stage ancestry and changed manifest rejection. Linux skips this Windows-specific test. Actual Windows run pending.


## DIAG-01 — компактная диагностика
Одна постоянно видимая строка: выбор записи, текущий номер окна, единый JSON с событиями и вложенным бенчмарком. Отдельные ручные проверки, аппаратная панель, ручная калибровка и панель кэша удалены. Автоматическая проверка PCM, восстановление, кэш моделей и регистрация service worker сохранены. Схема старых заданий совместима; исторические поля не мигрируют. Аппаратная приёмка и локальный CI: NOT TESTED до выполнения локального конвейера. Сбой второго окна Whisper в standalone/WebGPU не исправлен; нужен повтор с единым журналом и данными текущей попытки. `elapsedSinceAttemptEventMs` — время с события перед dispatch, не чистое время GPU. Сравнение с предыдущей версией и изоляция повторного использования PCM требуются для подтверждения причины.


## DEC-01

| Gate | Expected | Status |
| --- | --- | --- |
| DEC-CORE-1 | Real WASM synthetic WAV -> mono 16 kHz; invalid compressed input rejected | Tests added; NOT TESTED |
| DEC-CORE-2 | MP3/AAC/FLAC/Ogg/WebM; PCM compared with native FFmpeg | NOT TESTED |
| DEC-CORE-3 | Standalone file:// and web offline, cancellation, no network audio | NOT TESTED |
| DEC-CORE-4 | npm ci, typecheck, lint, Vitest, builds and preflights | NOT TESTED |


## DEC-02

| Gate | Expected | Status |
| --- | --- | --- |
| DEC-STREAM-1 | Real FFmpeg WORKERFS, synthetic WAV overlap, repeat seek, tail and close | Tests added; NOT TESTED |
| DEC-STREAM-2 | >128 MiB real MP3/VBR/AAC; bounded memory, correct tail/overlap | NOT TESTED |
| DEC-STREAM-3 | Reject short/non-finite PCM and invalid source; cancellation | Tests added; NOT TESTED |
| DEC-STREAM-4 | Offline/file://, full CI, checkpoint recovery and real Whisper | NOT TESTED |


## DEC-03

| Gate | Expected | Status |
| --- | --- | --- |
| DEC-REC-1 | Typed transient errors consume durable recovery budget; deterministic failures stop | Tests added; NOT TESTED |
| DEC-REC-2 | Resume pins provider/route/revision and retains saved text | Tests added; NOT TESTED |
| DEC-REC-3 | JSON omits raw errors/audio/transcripts and labels decoder/phase | Tests added; NOT TESTED |
| DEC-REC-4 | Real worker timeout, reopen/split, cancel and retry, checkpoint reload | NOT TESTED |


## DEC-04

| Gate | Expected | Status |
| --- | --- | --- |
| DEC-REF | Native FFmpeg 7.1.5 synthetic five-format full/seek/tail comparison | PASS for generated samples only |
| DEC-DIST | Actual production FFmpeg decode via file:// and cached offline web | Tests added; NOT TESTED |
| DEC-41 | Actual browser FFmpeg distant seek and six subwindows | Test added; NOT TESTED |
| DEC-RETRY | Runner typed failure recovery and durable reservation | Tests added; NOT TESTED |
| DEC-CI | npm ci, typecheck, lint, Vitest, both builds and browser suites | NOT TESTED |
| DEC-HW | Real recordings, WebGPU/WASM and memory | NOT TESTED |


DEC-04 local iteration 1: dependencies/typecheck/lint/Vitest 234/234 PASS; Playwright 14/16, two valid WAV stream opens FAIL at FFprobe. Candidate patch addresses known core 0.12.10 false -1 and reads validated JSON from a fresh file; new probe diagnostics. Revised candidate NOT TESTED; no main merge.


DEC-04 iteration 2: Vitest 238/238, primary Playwright 16/16, standalone/web builds and web preflight PASS; offline 5/6 (file:// FFmpeg only). Standalone worker transport changed to inline core and cloned compressed Blob; revised candidate pending local CI.


DEC runtime follow-up: main 918d0f1 local CI PASS (239 unit, 22 browser); real full FFmpeg decode exit 1 twice, root cause unknown. New bounded diagnostic categories and real synthetic MP3 browser test; revised candidate NOT TESTED. Strict decode/PCM policies unchanged.

## PIPE-02 candidate gates
- PCM-01 unique sample metrics across overlap; quiet/out-of-range finite audio unchanged; final callback cancellation — isolated logic partial PASS, Vitest NOT TESTED.
- PCM-02 absolute index and exact coverage; full and stream failure retain checkpoints; prefetch evidence published at consumption — isolated logic partial PASS, integration NOT TESTED.
- PCM-03 real recording decode quality, memory/time regression and local full gates — NOT TESTED.

## PIPE-03 candidate gates
- ORCH-01 ordered execution, dependency skips, failure/cancel, concurrent/duplicate rejection, export request/manual fallback — standalone controller tsc and 7/7 Node PASS, Vitest NOT TESTED.
- ORCH-02 JobRunner integration: resume and preserve committed ASR, fail before dependent stages, deferred streaming gate, export and FIFO invariants — tests authored, NOT TESTED.
- ORCH-03 exact stacked release local CI, real device regression and base reconciliation with decoder fix — NOT TESTED.

## PIPE-04 candidate gates
- CP-01 bounded chunk fingerprint, manifest publication, corruption, profile identity, raw JSON and cancellation — exact manager standalone tsc + 8/8 Node PASS; Vitest NOT TESTED.
- CP-02 IndexedDB v1/v2->v3 migration, source contract, old reader rejection and job deletion; JobRunner commit failure/replay, invalid RAW and speaker cancellation — tests authored, NOT TESTED.
- CP-03 real file:// SHA-256, storage quota, resumed stream window 41, rollback rehearsal and exact candidate local CI — NOT TESTED.

## PIPE-05 candidate gates
- REC-01 durable attempt/cycle arithmetic, shared retry cap, stale metadata, valid RAW at exhaustion, numeric export — exact standalone tsc + 8/8 Node PASS, Vitest NOT TESTED.
- REC-02 JobStore and JobRunner fault injection, retry across reload, two-attempt split/whole stream path, reservation failure, Watchdog disposal, diarization and RAW replay — tests authored, NOT TESTED.
- REC-03 exact release candidate local CI, reconciliation with #76, real-device fault/reload and performance acceptance — NOT TESTED.

## PIPE-06 candidate gates
- LIFE-01 model release decisions, idle lease expiry/cancel, idempotent retirement, failure latch — exact helper standalone tsc + 5/5 Node PASS; Vitest NOT TESTED.
- LIFE-02 model and decoder ownership/cleanup, early release, queue pause and preservation, abort and recovery — integration tests authored, NOT TESTED.
- LIFE-03 exact release candidate local CI, 10-file real-device RAM/VRAM regression, cache/idle latency, #76 reconciliation — NOT TESTED.

## PIPE-07 candidate gates
- VAD-01 framing/context, state carry, padding/merge, invalid results and map bounds — exact helper tsc + 6/6 Node synthetic checks PASS, Vitest NOT TESTED.
- VAD-02 pinned model load/cache/runtime, stage fallback/cancel, RAW reuse, original ASR windows intact — tests authored, actual ONNX/browser/project NOT TESTED.
- VAD-03 local mandatory CI, RU/EN labeled speech recall and quiet speech, boundary errors, memory/time, streaming compatibility and #76 reconciliation — NOT TESTED.

## PIPE-08 candidate gates
- SEG-01 geometry, exact overlap/full coverage, deterministic 1000 generated maps, legacy lock and corrupt plan rejection — exact planner/VAD strict tsc + 6/6 Node groups PASS; Vitest NOT TESTED.
- SEG-02 immutable IndexedDB plan, publish before ASR, resume exact geometry after interruption with flags off, progress/diagnostics and boundary ownership — tests authored, NOT TESTED in full project.
- SEG-03 real VAD/quiet speech, paired WER/boundary/RTF tests, local mandatory CI and #76 reconciliation — NOT TESTED.

## PIPE-09 candidate gates
- ASRQ-01 RAW/timestamp metrics, repeat and near-silence warnings, bounded analysis, atomic summary and redaction — exact helper strict tsc + 7/7 Node PASS; Vitest NOT TESTED.
- ASRQ-02 local plain TXT WER normalization/edit distance/bounds/privacy — exact script 4/4 Node smoke PASS; Vitest NOT TESTED.
- ASRQ-03 RAW replay/invalid metadata, JobRunner warning-preservation, JobStore transaction and full local CI — authored, NOT TESTED.
- ASRQ-04 real paired WER, hallucination/quiet speech manual review, timing/RTF/memory and #76 reconciliation — NOT TESTED.

## PIPE-10 candidate gates
- ALIGN-01 exact CTC path, repeated symbols, word offsets, bounds, weak scores, immutable metadata and 200 exhaustive cases — strict standalone tsc + 7/7 Node PASS; Vitest NOT TESTED.
- ALIGN-02 independent stage, RAW reuse, ordinary fallback, stale metadata and diagnostic privacy — project tests authored, NOT TESTED.
- ALIGN-03 real RU/EN q8 model loading, output geometry/provider, word accuracy/coverage, resources, local mandatory CI and #76 reconciliation — NOT TESTED.

## PIPE-11 candidate gates
- SPK-11-01 word splits and original text partition, strict overlap/unknowns, source bounds, deterministic replay, summary/rollback — exact compiled helper + 6/6 Node synthetic checks PASS; Vitest NOT TESTED.
- SPK-11-02 word result/RAW reuse, flags off, missing RAW and empty-map baseline, atomic speaker storage and diagnostic privacy — project tests authored, NOT TESTED.
- SPK-11-03 real Pyannote/WeSpeaker and CTC, DER/word assignment coverage and accuracy, long input/memory, full mandatory local CI and #76 reconciliation — NOT TESTED. Streaming global identity research only.

## PIPE-12 candidate gates
- QUEUE-01 active preservation, high/normal FIFO, demotion, corrupt rank/control and revision/overflow — exact helper strict tsc + 5/5 Node PASS; Vitest NOT TESTED.
- QUEUE-02 pause after current job, persisted priority/paused reload, explicit resume, remove without data loss, failed resume storage and retry, independent control — JobRunner/JobStore tests authored, NOT TESTED.
- QUEUE-03 browser pause/reload and priority order, existing mandatory FIFO/ASR replay/worker failure isolation, five-recording actual queue, build/local CI and #76 reconciliation — NOT TESTED.

## PIPE-13 candidate gates
- FINAL-01 structural completion, invalid/empty output, timestamp advisory, speaker text partition, readback mismatch, privacy — exact helper strict tsc + 8/8 Node PASS; Vitest NOT TESTED.
- FINAL-02 pending output replay after reload, storage failure pause, export failure/manual download without inference, empty text and recovery TXT — project tests authored, NOT TESTED.
- FINAL-03 actual file downloads, local UI, complete local CI, readback overhead and #76 reconciliation — NOT TESTED.

## PIPE-14 candidate gates
- OBS-01 measured stage totals, unknown/interrupted time, failures, retries/artifact reuse, 6000-event bound and closed projection — exact helper strict tsc + 7/7 Node PASS; Vitest NOT TESTED.
- OBS-02 durable resume, final export outcome persistence, diagnostics privacy, empty transcript warning and expandable UI — tests authored, full integration NOT TESTED.
- OBS-03 real hardware/backend evidence and overhead, full mandatory local CI, previous model acceptance and #76 reconciliation — NOT TESTED.

## PIPE-15 integrated release gates
- RELEASE-01 verify all 16 stage heads as ancestors, base current, no unrelated workflow/dependency changes, exact final PR manifest — verify via GitHub compare and review.
- RELEASE-02 #76 actual damaged-frame acceptance/rejection and overlapping change reconciliation — BLOCKED.
- RELEASE-03 stable local mandatory CI, exact tested commit and standalone artifact — NOT TESTED (DNS).
- RELEASE-04 real device T01–T15, paired quality and resource comparison, migration and rollback — NOT TESTED. See PIPE-15 release document.

DEC frame recovery candidate: actual full-route failure classified damaged-frame/other twice. One durable timestamp-compensated recovery before any checkpoint, strict default and validation/diagnostic gate; streaming unchanged. Native synthetic damaged MP3 experiment PASS; new browser regression and real recording NOT TESTED. See DEC-06_FRAME_RECOVERY.md.


## PERF-MAX-01
PERF-MAX-01: added profiler unit coverage for prefetch wait and host dispatch, including null GPU metrics. NOT TESTED: local npm gates, Playwright and hardware baseline.


## PERF-MAX-02
Existing speculative decoder failure regression now requires resumed scheduling and consumption after recovery. NOT TESTED: npm gates, Playwright, hardware throughput.


## PERF-MAX-03
Added unit cases for expansion, rollback, lower profiles, unknown memory and recovery caps. NOT TESTED: local npm gates, Playwright, real hardware.


## GPU-MAX-01
GPU-MAX-01: numeric aggregate privacy and simulated manager handshake tests added. Local npm/Playwright gates and real-device callback delivery NOT TESTED.


## GPU-MAX-02
Added simulated manager test for maximum-mode adapter hint and session reuse. Local npm/Playwright gates and actual acceleration NOT TESTED.


## ENGINE-02
Added transform unit tests; local gates and hardware NOT TESTED. Compare baseline and #encoder-capture=1 on identical new jobs. Do not enable by default.


### ENGINE-02 implementation
Added comparison against pinned Whisper timestamp processor, mock GPU output ownership/failure cleanup, bounded per-window observations. Local CI and physical hardware NOT TESTED.


## ENGINE-03
Opt-in #backend-compare=1 runs the first four identical full-decoded windows on WASM then WebGPU, fresh session per backend, no transcript/checkpoint commits or speaker pass. Export benchmark.backendComparison; initialization separate, text equality only, first window cold, no automatic winner. Fast timestamp experiment disabled by default after regression. Decoder evidence optional. Local gates/hardware NOT TESTED.


- ENGINE-04: decoder trace bounds, validation, mock session run and cache observation; local test suite and real-device five-run comparison NOT TESTED at authoring.



- ENGINE-05: text-only progress, real count semantics, no progress bar/control, status placement, visibility diagnostics; local full suite and device tests NOT TESTED at authoring.

- ENGINE-06 speaker-counter: unit regression for final cluster count, unknown active/retry/legacy count, unchanged text exports. Local npm/Playwright and hardware NOT TESTED.

- ENGINE-07: synthetic steady/slow/cold calls, missing evidence, visibility/generation transitions, one-restart budget, committed-checkpoint integration; full local CI and real hardware NOT TESTED at authoring.

## PARALLEL-01

| Проверка | Покрытие |
|---|---|
| Очередь PCM | FIFO, один производитель, лимит 2/4, запрет повторной выдачи, отмена и остановка после ошибки |
| Последовательный диспетчер | Выдача и фиксация полного маршрута, готовность PCM, возобновление и монотонный прогресс по сохранённым окнам |
| Диагностика | Раздельный wall-clock RTF и прежний RTF попыток, длительность измеренного хвоста задания, безопасный JSON |
| Контрольная запись | Повторные реальные прогоны, ручная сверка таймкодов и говорящих, сравнение окон 14–19; статус в [PARALLEL-01](performance/PARALLEL-01.md) |

Локально пройдены typecheck, lint, 18 сценариев Playwright E2E, 6 сценариев Playwright offline, сборки и обе проверки пакетов. Тест CI-06 проверяет точное совпадение байтов журнала до и после чтения. Это позволяет запускать проверку и в средах Windows PowerShell 5.1, где недоступен `Get-FileHash`.

- ENGINE-06/07 local candidate 7e4a084: npm ci and TypeScript passed; ESLint exit 1, later checks not reached (sanitized diagnostic excludes lint rule/location). Removed unused mock parameter under typescript-eslint recommended rules; retained exact model-argument assertion and simplified speaker count narrowing. Revised candidate requires full local CI rerun; not yet verified.


## MEM-01
| Gate | Expected | Status |
| --- | --- | --- |
| MEM-UNIT | Opt-in, bounded timeline, deduplicated shape-only KV estimates, unknown values | NOT TESTED (test added) |
| MEM-SYSTEM | Windows JSONL counters, missing counters null, flush on stop | NOT TESTED |
| MEM-REAL | 30-window real WebGPU job, existing ASR checkpoints intact, timeline correlated with external collection | NOT TESTED |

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

Time codes: проверяется оценка по сохранённой длительности, прочерк до первого результата и точный итог после завершения ASR.

## Возврат WebGPU после WASM

Возврат WebGPU проверяется после тайм-аута окна: успешное окно WASM сохранено до инициализации, следующие окна выполняются на WebGPU или на WASM при недоступности GPU.

## Параллельное восстановление окна Whisper

Проверяются минутный предел при продолжающихся сигналах активности, параллельный запуск следующего окна, порядок сохранения и переход на WASM при недоступности WebGPU.

### Raw MP3 recovery
- scripts/rawMp3.test.mjs checks frame boundaries, embedded JSON trailers, independent restart and conservative fallback.
- tests/e2e/ffmpeg-core.spec.mjs checks a synthetic stream with a gap and truncated frame across 34 real WASM reads.
- Local standalone decoder check passed 160 consecutive overlapping windows with exact lengths and matching overlaps. Real Whisper inference and diarization on this recording were not tested.

### Streaming speaker tests
- scripts/speaker-stream.test.mjs checks global label continuity against full PCM with synthetic model callbacks, cache limits, and rejection of short reads.
- JobRunner and JobRow tests cover reopening a completed stream for speakers without repeating ASR.
- Local standalone test with real decoding and substituted segmentation and embedding runners passed through the final sample of a recording over one hour. Real model accuracy and speaker inference timing on that recording remain unverified.

### Queue and model regression coverage
- JobRunner exercises eight saved future results, cancellation and reload, alternating GPU and WASM attempts, partial export, and a stream retry reading only the gap. These tests use injected inference workers.
- Browser acceptance checks Base selection, a separate cache namespace, job model capture and reload using synthetic weights. Cache unit tests check complete and incomplete Base profiles. Real model throughput and hardware accuracy are not inferred from these tests.

### Base download verification
A temporary standalone Chromium profile downloaded the actual multilingual Base quantized encoder and merged decoder, initialized the model, then initialized it again after offline reload. This covers the WASM profile. WebGPU weights and performance were not verified. Browser tests also cover deferred preparation during lock contention.

## Media import and recording enhancement

src/mediaImport.test.ts checks extensions, size boundaries, PCM handling, URL parsing, resource keys and bounded downloads. tests/e2e/media-import.spec.mjs generates delayed MOV audio with the installed FFmpeg core and compares PCM across seeks. tests/offline/media-import.spec.mjs exercises file:// import with mocked Drive responses, captured settings and narrow layout. Real phone footage, a full 1 GiB import, live Drive and hardware Whisper accuracy remain NOT TESTED.

## GigaAM acceptance

- src/ml/giga.test.ts covers manifest sizes, cache completeness, silent PCM and token grouping.
- tests/e2e/gigaam.spec.mjs covers exclusive selection and placement at 360, 768 and 1366 px.
- Real-model check in Chromium from file:// with local copies of pinned ONNX weights and the public GigaAM example.wav. Verify words, increasing timestamps, completed job and TXT controls. Reload, disable network, select cached model and wait for ready.
- Before release repeat on Edge and Chrome using direct downloads, a long reference meeting, interruptions, speaker attribution and mixed model queue. Compare error rate, peak RAM and wall time with Whisper Small.

tests/offline/model-clear.spec.mjs uses isolated Chromium storage to verify cancellation, removal of complete and partial model fixtures, retention of other models and state after reload.

GigaAM TXT grouping is covered by formatTranscript and jobRunner tests and tests/offline/gigaam-export.spec.mjs for three real downloads from a saved synthetic job.

## Настройки вкладки

tests/offline/tab-preferences.spec.mjs проверяет значения при открытии локального HTML, повторное обновление страницы с изменёнными настройками и повторное открытие файла после закрытия вкладки.

## GigaAM v4 RNN-T · WebGPU

В tests/offline/tab-preferences.spec.mjs проверяются GPU по умолчанию, выбор CPU, обновление и новая вкладка. Аппаратная проверка требует фактических команд WebGPU при обработке окна, затем переключения на CPU и повторного запуска из кэша.

## Восстановление окон GigaAM v4

Тесты GigaAM v4 в jobRunner, gigaManager и JobRow проверяют возврат после начального отказа и неудачного опережения, ручной CPU, ошибки Worker, восемь опережающих результатов, отмену и продолжение, раздельную индикацию и упорядоченную публикацию.

## Параллельное распознавание GigaAM v4

Тесты JobRunner проверяют два WASM Worker с WebGPU и без него, повторное использование сессий, отказ GPU, сохранение вне очереди, отмену и продолжение. В Edge на AMD RDNA 2 с локальными весами и 105 с тишины наблюдались три активных окна и сохранение 4/4. Это проверка выполнения, качество речи и ускорение длинной записи не измерены.

## Индикация окон

JobRow проверяет расположение номеров окон, отсутствие сменяющейся плашки и короткие статусы Speakers для обычной очереди и восстановления. Проверена ширина строки для трёх трёхзначных номеров на экранах от 360 до 1920 пикселей.

- Auto v7.5 | scripts/Test-CI06.ps1 | Mocked PR eligibility and two sequential merges with one local CI and HTML installation per merge.

- Recovery and GigaAM windows | recoveryManager, jobRunner, JobRow and acceptance tests cover committed vs pending reservations, restored FIFO, countdown and window labels.

- Update v7.7 | Test-CI06.ps1 | Mixed local/remote plan, control characters, empty queue and sequential integrations.

- Update v7.9 | Test-CI06.ps1 | Main-only check, completed steps, mixed queue, two independent PRs and one verified package with two stages.

## GIGAAM-WINDOWS-UI (candidate)
- JobRow: порядок GigaAM → Окна → Time codes; реальные номера WASM/WASM2/WebGPU с разделителями, отсутствие №, пустое состояние при отсутствии активных окон, обе модели GigaAM во всех стадиях, без чужих или устаревших окон.
- Playwright acceptance: видимость на активной и ожидающей записи RNN-T; Multilingual v2 — активное окно WASM, сброс при отмене, сохранение строки после завершения. Синтетическая запись и mock ML, не аппаратная приёмка.
- Полная локальная проверка и реальная запись — обязательны перед приёмкой.

## Current PERF-07 — adaptive budgets
| Case | Expected | Status |
| --- | --- | --- |
| Unknown/invalid heap | Existing capacity-based admission, no fabricated measurement | NOT TESTED |
| Heap >= 90% of browser JS heap limit | No new auxiliary ASR/PCM/overlap admission, sticky across mode changes | NOT TESTED |
| Explicit allocation failure | Primary-session recovery, no extra speculative model | NOT TESTED |
| Pool pressure mid-job | Drain in-flight work, ordered commits, no replay | NOT TESTED |
| New run | Reset restriction and re-evaluate | NOT TESTED |
| Real device under system memory pressure | Collect diagnostics and compare completion/RTF, not inferred RAM/VRAM | NOT TESTED |

## PERF-07.1
| Scenario | Expected | Status |
| --- | --- | --- |
| ResourceManager medium/max | 2 CPU + 2 GPU when admitted; eco 1 + 1; pressure shrinks lanes | NOT TESTED |
| Four active GigaAM windows | Independent Worker ownership, ordered checkpoint publication, no replay | NOT TESTED |
| Second GPU init failure | Retire auxiliary; primary GPU and CPU lanes finish | NOT TESTED |
| UI | Two WebGPU and two WASM window IDs when active | NOT TESTED |
| Real device | Actual GPU binding and stability; no physical-adapter inference | NOT TESTED |
| Second GPU device loss | Recover reserved window, retire only auxiliary, ordered commits | NOT TESTED |

## Current PERF-08 — acceptance reporting
| Case | Expected | Status |
| --- | --- | --- |
| Separate CPU/GPU peaks vs 2+2 overlap | Record actual simultaneous logical windows only | NOT TESTED |
| Diagnostic v1/v2 | 15 cells per revision/launch, missing explicitly marked | NOT TESTED |
| Mixed modes / incomplete / warnings / legacy | No false coverage, missing metrics remain unknown | NOT TESTED |
| Privacy | Only bounded numeric/allowlisted fields in JSON/CSV | NOT TESTED |
| Actual hardware | Operator performs 15 cases and reliability checks | NOT TESTED |


## RM-01–03 — pooled ASR optimization (candidate)
RM-01–03: pool lookahead during inference, durable reservation before dispatch, bounded buffer/rotation and pressure restrictions, lane timing and stable throughput-based dispatch order. Local full CI and actual device acceptance NOT TESTED; run BAT then repeat same track.

Idle auxiliary model sessions are retired at the pool tail when no more fresh windows remain, while preserving a CPU for a possible in-flight GPU retry. The primary is never retired by this rule.


## RM-04.1 — GigaAM phase observability (candidate)
Added numeric validated observation regression; syntax checks only. Full local CI and real hardware measurements NOT TESTED. Export with logging enabled and verify per-window GigaAM phase totals for both backends.


## RM-04.2 — opt-in GigaAM WebGPU compatibility probe (candidate)
Validation tests cover opt-in, numeric report, worker retirement before primary initialization. Syntax check only; full local CI and actual WebGPU hardware NOT TESTED. In logging-enabled fresh HTML, use a short GigaAM v4 run with cached weights and `#giga-gpu-probe=1`; export and inspect `model-ready.gigaGpuProbe`.

## RM-04.3 — GPU-resident RNNT (candidate)
Regression checks cover token/frame equality, argmax bounds/tie rule and bounded route telemetry. Real WebGPU shader execution, repeated-window equivalence and local CI require user acceptance. On clean tab without probe flag, run the same 93-window track in Medium, speakers disabled, export diagnostics; compare rnntPath, residentFallback, paired timings and ASR wall time. Confirm CPU fallback and no changed text/timestamps. Do not equate mocked tests with hardware acceptance.

## RM-04.7 — practical comparison (candidate)
Unit tests cover flags/defaults, lane cap (never increases policy admission), independent cache identity, raw ASR contract, float16 conversions and diagnostic fields. On same 93-window track, speakers disabled, fresh tab/job and logging enabled: A `#giga-encoder=int8&giga-gpu-lanes=2`, B `#giga-encoder=int8&giga-gpu-lanes=1`, C `#giga-encoder=fp16&giga-gpu-lanes=1`; optional D FP16 two lanes if memory permits. No GPU probe flag. First FP16 run may download 474 MB; compare ASR wall time excluding init and inspect encoderRequested/encoderPrecision/encoderFallback, peak GPU/CPU lanes and output text/timestamps. Full local CI, real GPU and quality acceptance NOT TESTED by author.

## RM-04.8 — reference pair (candidate)
Tests verify GigaAM v4 normal cap in eco/medium/max, ordered commits, no wasm2/webgpu2 lanes, adaptive budget, unchanged Whisper/CPU-only policy. Existing 3/4-lane recovery tests use a test-only cap override to retain generic stress coverage. User runs one ordinary HTML (no hash), one fresh GigaAM v4 job, logging on, speakers off for ASR timing. Inspect latest build revision, actual encoderPrecision=int8, rnntPath=cpu, peak CPU/GPU windows <=1 when using the WebGPU pool and zero inference failures. Full CI and actual device acceptance pending.

## RM-04.9 — stabilization and expanded logging (candidate)
Restore existing 2+2 pool/recovery regressions and eco 1+1 test. Add validator and callback summary tests (bounds, invalid events, no-events, fence status, output/timing fields); verify manager logging flag reaches Worker. On ordinary iScribe.html use medium, logging enabled, one job, no hash flags; inspect 2+2 admission/window counts (if memory permits), encoderPrecision=int8, rnntPath=cpu, phase fields and one ortSample per GPU Worker. Do not compare sampled-window latency to uninstrumented windows as an exact benchmark. Full local CI and actual ORT callback/GPU acceptance NOT TESTED by author.
