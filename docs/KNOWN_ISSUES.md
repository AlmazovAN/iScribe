# Known issues and risks

A browser can delay the ten-second resume timer in a suspended tab. A saved pause or a busy processing lock prevents automatic inference.

Late external weights can revise progress. An animated bar indicates an unknown total. Model size after reload depends on cached Content-Length headers. Missing sizes appear as — МБ. Speed and accuracy dots are relative estimates.

New jobs default to JS clustering. RUST is optional. On a WASM clustering failure, the worker falls back to JS and records the backend that actually ran in diagnostics.

The default update launcher needs the same dependencies, Chromium and local test ports even when there are no ready release PRs. If a required check fails, the previously installed HTML stays in `dist`.

Time code totals are estimates while transcription is running. The percentage uses the fragment count, so completed text can reach 100% before the audio end timestamp. An unknown or zero denominator displays a dash.

A WebGPU timeout can stop the parallel speaker worker. The sequential pass runs after transcription. Live worker numbers are transient and are not restored from the saved queue.

Decoder session time is inclusive wall time. KV locations are observed at the ONNX session boundary and do not measure upload, readback or GPU kernel time. A failed worker may leave only a partial profile.

The elapsed deadline is checked when the browser runs the watchdog. A suspended page can defer recovery. Auto-restarted diarization reads from the beginning because intermediate segmentation and embeddings are not checkpointed.

The browser file picker does not expose filesystem creation time. If the original is unavailable and has no saved date, legacy TXT exports use the date in its name or the job timestamp.

A dash in the Whisper window row during recognition indicates that neither backend is currently processing an ASR window.

## Short Whisper tail and worker recovery

An HTTP request count does not measure transfer bytes. Browser HTTP cache hits are possible. Tail recovery can change text or timestamps at the seam.

## Whisper seek recovery

Seek recovery can change text or timestamps near a slice boundary. If the smaller slices cannot place speech or advance, the attempt reports an error for normal window recovery. The synthetic regression suite cannot establish output quality on the affected recording.

## Unified diagnostics

The unified export covers jobs still present on this device. Each retains up to 4096 recent trace events. Recording numbers are local to the download and ordered by first retained event. Paused logging does not stop recognition, recovery or the live progress display.

## Unified streaming and CPU speakers

A legacy full job can move to streaming only with the same decoder revision and compatible checkpoints. Jobs pinned to experimental full PCM segmentation, alignment or word speaker artifacts require a new job. Existing saved text remains available. Streaming skips the old full PCM VAD and word alignment experiments. Speaker overlap requires cached speaker models, eligible fresh multi-window jobs, WebGPU and device hints. Recovery or sustained slowdown can return processing to sequential speakers. The 20,000-second speaker limit is unchanged. Actual device throughput and GPU utilization are unverified.

## Whisper Base optimization parity

Base WebGPU speed, output equivalence on real speech and memory usage on integrated GPUs remain unverified. Encoder output placement is a request. Check gpuEncoderOutputs before attributing any speedup to it. Speaker overlap retains the existing admission and slowdown checks.

Diagnostics distinguish the selected mode (requested) from the execution profile (effective). Medium normally runs as max. Both modes use browser backends. Dedicated NVIDIA CUDA support remains future work.

## Experimental clustering

- **RUST** is opt-in. Unsupported vector shape, WASM failure or invalid labels trigger explicit JS fallback; timings are not a Rust success when fallback occurs.
- Synthetic vectors match the pinned JS labels, but real WeSpeaker embeddings, speaker boundary quality, speed on Windows/VDI and real offline model inference remain **NOT TESTED**.
- A fresh job is required for a fair comparison or changing a completed/pinned word assignment. Changing the switch alone does not restart an active task. A run reusing a checkpoint has no new clustering measurement; compare matching vector counts on fresh jobs.
- The Rust implementation is CPU/WASM, single-threaded; synthetic speedup applies solely to clustering, not end-to-end diarization/Whisper.

Speaker time during an active pass is an estimate derived from the model stages. The recognition meter still advances on durable window commits.

A pending speaker-model download is a request for the current browser session. It is serviced between recordings.

The Diagnostics log retains the latest 256 events per recording. Hardware acceptance still requires manual trials.

The Colab prototype simulates queue activity locally. Authentication, Drive transfers, Python execution and actual Colab disconnect are pending integration.

The standalone HTML contains the browser runtime and supplies the WASM bytes directly to each engine worker to avoid file-origin Blob loading failures. First-use model downloads still require network access, and offline model availability depends on the browser cache for the address used to open the file.

| ID | Priority | Observation | Evidence / next verification |
| --- | --- | --- | --- |
| IS-001 | P0 | Real 14:31 MP3 processing was interrupted | PR-22 adds structured trace export; PR-23 adds decoded PCM/window validation; reproduce original MP3 with real Whisper Small; root cause unknown |
| IS-002 | P0 | Real hardware acceptance incomplete | Execute `docs/PR18_BROWSER_ACCEPTANCE.md` G1–G10; mocked E2E does not count |
| IS-003 | P1 | Earlier model card appeared to download 337.5 MB again | Distinguish HTTP transfer, cache hit and ONNX initialization in browser Network tab |
| IS-004 | P1 | Historical 123 of 300 segments unlabeled by diarization | PR-28 counts gap/ambiguous/weak/boundary matches separately and prevents overlapping same-speaker turns from double-voting. True accuracy/coverage still requires same recording and annotated ground truth |
| IS-005 | P1 | Offline availability not confirmed | PR-26 adds local shell/runtime precache and model file checks; only real disconnected Whisper Small/speaker inference can confirm full offline execution on production domain |
| IS-006 | P1 | Resume decodes the entire source in normal mode | Files above 128 MiB seek to the next uncommitted window. Normal mode still decodes the source again. Profile RAM on real hardware |
| IS-007 | P1 | ASR watchdog can mistake silent slow inference for a stall | Test real slow WASM and visibility transitions |
| IS-008 | P1 | Browser storage can be evicted or quota-exhausted | Test storage failures and explicit export recovery |

PR-21 CI baseline: verify passed; browser-acceptance failed because Playwright 1.56.1 Chromium does not support the Ubuntu 26.04 image behind ubuntu-latest. PR-22 pins that job to ubuntu-24.04, awaiting CI verification.

PR-23 validation cannot detect all damaged compressed MP3 frames: a browser decoder may conceal corruption. Actual hardware and MP3 reproduction remain mandatory.

PR-24 adds defensive timeouts during model init and speaker processing; a slow but legitimately silent model can still be stopped, and browser device-loss handling needs real hardware testing. Existing ASR/diarization transcript guarantees must remain in place.

PR-25 upgrades the same IndexedDB database to version 2 using lazy per-job migration. **Rollback warning:** older deployed builds opening version 1 will encounter `VersionError` after upgrade. See `docs/PR25_STORAGE_OPTIMIZATION.md`.

PR-26 pre-caches only same-origin, versioned application assets; model weights remain under Transformers CacheStorage. Browser quota/eviction, production deployment and real inference still need testing.

PR-27 restores enqueued file order from IndexedDB. Heavy ML is resumed by a user click, not run automatically on page load. A failed IndexedDB write may leave only an in-memory queue; do not claim persistence in that case.

PR-28 improves deterministic timeline joining but does not tune the underlying speaker models; unknown labels may remain or increase conservatively. It must not be called an accuracy improvement on the reference MP3 before actual comparison.

PR-29 reports browser-observed ASR timing and main-thread JS heap samples, but does not measure GPU VRAM or total process RAM. Synthetic CI fixtures are not actual Whisper performance measurements; see `docs/PR29_BENCHMARKS.md`.

PR-30 adds unverified hardware evidence and a runbook; it does not establish actual Whisper Small, GPU fallback, VRAM or diarization performance on the user's device. CI artifacts explicitly use mocked ML and must never be treated as real hardware acceptance.

PR-31 reduces UI density and introduces an automated distribution integrity gate, but a static package PASS cannot guarantee real Whisper inference, ChatGPT Sites publishing, or safe rollback after IndexedDB v2 migration. The footer exposes only the built commit SHA; verify it against the deployed commit. See `docs/PR31_UI_RELEASE_PREP.md`.

No issue above is declared fixed without a reproducible test and observed outcome.


## Streaming reliability — PR-07
- Original 41/154 stall on 63:54 / 146.5 MB recording: cause not confirmed; real-device reproduction and acceptance pending.
- Foreground timers cannot interrupt a completely blocked main thread or independently bound IndexedDB writes. Native rendering/disposal may retain resources. JS heap is not full process or GPU memory.
- Strict fallback coverage may reject valid timestamp discontinuities; 5 s split and 20-window rotation need actual MP3 profiling. Fresh-decoder inspection cannot reproduce cumulative resource pressure.
- Stale metadata that would reset recovery reservations is rejected; reload the stale tab before continuing. Do not clear site data.

PERF-01: browser resource hints and host wall-clock measurements are not CPU/GPU utilization or full process memory; effective WASM threads and transfer time remain unknown. See [PERF-01](performance/PERF-01.md).

PERF-02: browser device memory is a coarse hint, not free memory. Mode pacing, provider calibration, WASM configuration and bounded prefetch are implemented in PERF-02–05; real speed and power effects remain unverified. The maximum mode does not bypass safeguards.

PERF-03: provider-specific dtype remains controlled by the engine; single-fragment exact text agreement is not a quality guarantee. GPU adapter preference and GPU buffer residency have not been implemented. Calibration may need additional model files and should be run on representative speech.

PERF-04: file-origin standalone remains one WASM thread. Isolated local server uses a separate storage origin. Worker acknowledgement is pre-init configuration, not actual ORT thread count. Real model inference and provider-specific compatibility remain to be tested.

PERF-05: prefetch disabled for unknown/low memory hints; reported device memory is not free RAM. Prefetch timing overlaps ASR and native decoder memory is not measured. Existing queued windows may drain after a profile change; failure retires lookahead.

PERF-06: actual engine transport and standalone WASM binary clone remain unchanged. Idle model release may add initialization time on subsequent jobs. Browser/OS memory reclamation is not guaranteed by disposal.

PERF-07: abrupt tab loss can omit deferred noncritical trace events since the last durable transaction; text/checkpoints and retry reservations remain atomic. Whole-transcript immutable append and full visible log rendering on opening remain.

PERF-08: streamed diarization remains unavailable. Engine exposes coarse speaker progress, not separate kernel timings; GPU/NN speaker providers and batched embeddings are not enabled. Actual WASM parallelism and diarization accuracy require hardware testing.

PERF-09: legacy baseline exports lack first-run build context; require manual verification. Comparator uses same size/duration and operator confirmation, not audio hash/device attestation. Real hardware and quality tests remain NOT TESTED. Comparison state is tab-local.

PERF-10: real hardware gates T01–T10/HW-1–7 remain NOT TESTED; no production deployment authorized by automatic CI. Independent isolated origin, mandatory old model cache verification, no automatic migration/transfer between origins. Browser/protocol observations are not proof of actual model execution. Integrated source merge is not a hardware-accepted release.

GPU-08: early lookahead can overlap metadata persistence but still competes for host resources. Scheduling lead is not actual GPU/CPU overlap or saved time. Existing two-window cap, one producer, rotation boundary and conservative retirement after decoder failure remain. No production GPU tensor transfer changes or full-audio pipeline changes. Full regression and hardware performance NOT TESTED.

GPU-09: adaptive depth uses host readiness and observed wait, not GPU utilization, energy, free RAM or proven speedup. Two-window eligibility may be unavailable because browsers expose coarse/capped device memory hints. Existing queued windows may drain during a trial. The thresholds are heuristics requiring real-recording acceptance. No automatic provider/model/dtype changes. Full suite and hardware NOT TESTED.

- Local pipeline: legacy release candidates without manifests need explicit selection; stale candidates must be refreshed against main. Automatic cleanup, remote success report and retry queue are deferred. Real Windows acceptance pending.


## DIAG-01 — компактная диагностика
Одна постоянно видимая строка: выбор записи, текущий номер окна, единый JSON с событиями и вложенным бенчмарком. Отдельные ручные проверки, аппаратная панель, ручная калибровка и панель кэша удалены. Автоматическая проверка PCM, восстановление, кэш моделей и регистрация service worker сохранены. Схема старых заданий совместима; исторические поля не мигрируют. Аппаратная приёмка и локальный CI: NOT TESTED до выполнения локального конвейера. Сбой второго окна Whisper в standalone/WebGPU не исправлен; нужен повтор с единым журналом и данными текущей попытки. `elapsedSinceAttemptEventMs` — время с события перед dispatch, не чистое время GPU. Сравнение с предыдущей версией и изоляция повторного использования PCM требуются для подтверждения причины.


DEC-01: full-file FFmpeg can use substantial memory; streamed route unchanged; GPL/source distribution review and real MP3/AAC and file:// tests required before release. Whisper stall root cause remains unconfirmed.


DEC-02: FFmpeg random-seek overlap, VBR duration/tail probe, repeated CLI memory behavior, WORKERFS availability and decoder-switch checkpoint compatibility require local validation. No silent source copy, padding or fallback is allowed.


DEC-03: untagged historical checkpoints are assumed legacy; experimental runs from DEC-01/02 must be recreated as new jobs. Real seek fidelity and full/stream recovery remain unverified.


DEC-04: FFmpeg full route still limited to one hour, streamed mode still excludes speakers; legacy removal deferred until migration/hardware acceptance. Native CLI reference PASS is not browser/WASM acceptance. Public distribution requires corresponding-source/license review.


DEC-04 local iteration 1: dependencies/typecheck/lint/Vitest 234/234 PASS; Playwright 14/16, two valid WAV stream opens FAIL at FFprobe. Candidate patch addresses known core 0.12.10 false -1 and reads validated JSON from a fresh file; new probe diagnostics. Revised candidate NOT TESTED; no main merge.


DEC-04 iteration 2: Vitest 238/238, primary Playwright 16/16, standalone/web builds and web preflight PASS; offline 5/6 (file:// FFmpeg only). Standalone worker transport changed to inline core and cloned compressed Blob; revised candidate pending local CI.


DEC runtime follow-up: main 918d0f1 local CI PASS (239 unit, 22 browser); real full FFmpeg decode exit 1 twice, root cause unknown. New bounded diagnostic categories and real synthetic MP3 browser test; revised candidate NOT TESTED. Strict decode/PCM policies unchanged.

PIPE-02: finite PCM and advisory signal statistics cannot establish absence of compressed frame damage, speech loss or discontinuity between independent windows. Actual validation cost and real audio acceptance remain pending. PIPE-01/#76 remain unaccepted.

PIPE-03: stage trace observations are not independent durable checkpoints; abrupt closure can lose latest stage events. Streaming decode-open/PCM deferred does not prove all windows valid. VAD, forced alignment and streaming speaker support remain unimplemented; stage persistence is PIPE-04. Full project gates pending.

PIPE-04: database v3 upgrade is forward-only for older v2 readers; require separate-profile migration rehearsal before deployment. Full PCM cache consumes local quota; orphan stream PCM can remain after abrupt exit until job removal; no immutable model weight hashes, no independent VAD/alignment or full reusable streamed PCM yet. Source uses SHA-256-of-chunk-hashes, not standard whole-file hash. Browser Web Crypto and actual storage/performance gates pending.

PIPE-05: speculative prefetch accounted on consumption, model initialization/rotation/manual preload outside durable ledger. Legacy retry history incomplete; prior decoder reservations conservatively retained. Global cap 10 is a design default, hardware and additional metadata I/O acceptance pending. #76 integration must reconcile full decoder recovery with ledger. No claim of confirmed Worker disposal when a lower layer suppresses failure.

PIPE-06: successful terminate request is not proof of RAM/VRAM returned to OS. Browser idle timers can be throttled; 120s lease is provisional. Full PCM can remain resident through speaker/export; lower-level suppressed or late opening cleanup failures are not fully observable. Actual memory and 10-job regression acceptance pending. #76 reconciliation remains mandatory.

PIPE-07: VAD is opt-in and advisory, no audio suppression; actual Silero weights, CORS/cache, ORT standalone/web initialization and RU/EN speech recall NOT TESTED. Model fetch and npm blocked by DNS in development. Thresholds provisional, no streaming VAD or per-frame durable recurrent state. Do not use empty speech map to drop audio.

PIPE-08: adaptive mode opt-in, no speech exclusion, variable window count and added PCM hashing/plan transaction. No real Silero, WER, boundary quality or hardware acceptance yet. Identical midpoint ownership does not prove equivalent ASR predictions. Streamed input stays fixed. Pinned plan requires compatible source/PCM; no automatic geometry reset.

PIPE-09: quality thresholds provisional, advisory not proof of hallucinations, whole-window near-zero signal only; repetition heuristics may flag correct speech. Engine generation options/batching not verified, real WER and overhead pending. No automatic deletion or inference retry on quality warning. Older committed windows not retrospectively checked.

PIPE-10: experimental alignment requires real model/provider and word timing/coverage validation. Unknown characters, digits, mixed language and weak scores can leave segments unaligned. No streaming or durable per-segment progress; no automatic retry. Original TXT/speaker timing unchanged; private word JSON contains text and must not enter diagnostics upload. Actual cost of q8 model loading and memory unknown.

PIPE-11: word speaker thresholds provisional, CTC coverage/real assignment quality and overhead not verified. Output rows may increase, compare counts with correct denominator. Full-pass labels are not identities across independent recordings/passes. Streaming requires verified embedding access/global clustering and remains unsupported; no DER improvement claimed. Pinned word mode fails closed on missing RAW; new acoustic pass requires new job.

PIPE-12: pause is at recording boundary, not mid-window. No aging guarantee for normal jobs, no complete cross-tab live queue synchronization; single controlling tab recommended. A failed control write cannot guarantee restored pause; UI marks it unconfirmed and blocks dispatch locally. Full local CI, browser UI and actual queue recovery not yet accepted.

PIPE-13: final QA is structural, not proof of speech accuracy or saved browser download. Full readback overhead and integration not measured. Readback mismatch blocks queue until reload; unconfirmed pause write may leave previous disk state. Earlier stage failures use existing partial/failure path, legacy results not retrospectively certified. Real browser and hardware acceptance pending.

PIPE-14: cumulative observations begin with this version, lost uncommitted events are not reconstructed, current in-memory report may exceed last checkpoint. Stage wall time and initialized backend do not establish hardware utilization. JS heap is sampled, not total RAM or GPU memory. Full-project tests, UI overhead and actual hardware measurements pending.

PIPE-15 release blocker: #76 DEC-FRAME-001 remains separate and overlaps 12 files. PIPE-01 comparison does not fix strict decoding. Resolve with real reference evidence before making final PR eligible. Do not mix PCM checkpoint identities. Integrated full CI and actual hardware not tested; no claim that all authored stage tests pass.

DEC frame recovery candidate: actual full-route failure classified damaged-frame/other twice. One durable timestamp-compensated recovery before any checkpoint, strict default and validation/diagnostic gate; streaming unchanged. Native synthetic damaged MP3 experiment PASS; new browser regression and real recording NOT TESTED. See DEC-06_FRAME_RECOVERY.md.


## PERF-MAX-01
PERF-MAX-01: actual GPU kernel time, system free RAM and operator placement remain unmeasured; host dispatch is not GPU transfer time. Real-device baseline is pending.


## PERF-MAX-02
Previously a speculative decoder failure permanently disabled lookahead for the job. The candidate recreates the queue only after successful recovery. Hardware speedup and GPU operator placement remain unverified.


## PERF-MAX-03
The 100 ms / three-miss thresholds are engineering hypotheses, not validated throughput or memory measurements. Browser memory hints do not report free RAM; standalone WASM remains single-threaded.


## GPU-MAX-01
GPU callback delivery can be delayed or incomplete; raw timestamp units are unverified. No operator assignment, CPU fallback, adapter identity, token count or utilization is established. Profiling overhead affects timings.


## GPU-MAX-02
Adapter hint is not actual GPU utilization, clock control or verified adapter selection. Exact installed engine sources could not be retrieved; encoder graph capture, decoder KV cache and tensor residency changes remain blocked pending source audit and real hardware evidence.


## ENGINE-02
Exact installed 4.3.1 bundle anchor unverified; if absent transform is skipped with build warning. Graph capture may reject CPU inputs, dynamic shapes or unsupported operators; remove #encoder-capture=1 and reload if failure. No automatic optimization or speedup claimed.


### ENGINE-02 implementation
Encoder residency is experimental; enable only with #encoder-gpu=1, not graph capture simultaneously. Unsupported distribution anchor leaves GPU option inactive. Encoder prepare elapsed time includes host and GPU work. Standalone WASM remains single-threaded; Transformers serializes ONNX sessions. Actual speed, resource utilization and quality NOT TESTED.


## ENGINE-03
Opt-in #backend-compare=1 runs the first four identical full-decoded windows on WASM then WebGPU, fresh session per backend, no transcript/checkpoint commits or speaker pass. Export benchmark.backendComparison; initialization separate, text equality only, first window cold, no automatic winner. Fast timestamp experiment disabled by default after regression. Decoder evidence optional. Local gates/hardware NOT TESTED.


- ENGINE-04: Decoder wall-clock speed varies at fixed call counts. Root cause unverified; detailed trace is bounded, session hook may be unavailable, no direct GPU utilization or transfer telemetry.



- ENGINE-05: actual root cause and static-UI performance gain remain unverified. Separate live encoder-window completion is unavailable; UI uses saved checkpoints.

- Speaker progress reports weighted stage work; final cluster count is not available until diarization returns. Do not equate clusters with verified people or percentage with measured audio duration.

- ENGINE-07: recovery can be costly or ineffective, thresholds are provisional. If recovery fails, resume from saved checkpoint. Missing/transitioning/truncated evidence does not trigger a restart. No proof of hardware cause or speedup yet.

## PARALLEL-01

Эффективность буфера на 2 и 4 окна, повторяемость WebGPU и качество на контрольной записи требуют аппаратной приёмки. Журнал не измеряет свободную RAM/VRAM и загрузку GPU. Для PARALLEL-02 нужна воспроизводимая последовательная контрольная точка.


## MEM-01 measurement limits
Main heap excludes native/worker/GPU memory; ORT heap and actual tensor residency are unavailable. Shape-derived KV output peaks are not global live tensor counts. Browser-wide Windows counters cannot isolate a single tab, and shared GPU/RAM metrics overlap. Separate baseline speaker assignment defect: all 59 reported turns rejected; root cause not established, not fixed by MEM-01.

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

Оценка общего числа фрагментов Time codes может меняться от окна к окну. До сохранения первых фрагментов итог обозначен прочерком.

## Возврат WebGPU после WASM

Если повторная инициализация WebGPU после успешного окна на WASM не удалась, приложение восстанавливает WASM с одним потоком. Повторный переход в том же запуске ограничен, а аппаратная стабильность зависит от браузера и устройства.

## Параллельное восстановление окна Whisper

В потоке опережение доступно при уже подготовленном PCM следующего окна вне границы ротации. При недоступности WebGPU работа продолжается последовательно на WASM. Опережающий результат хранится до очереди в памяти, чтобы при закрытии вкладки возобновление сохраняло непрерывную контрольную точку.

### MP3 recovery limits
Raw MP3 indexing skips Xing, Info and VBRI headers and requires consistent rate and channel count. It accepts up to 16 gaps of at most 64 KiB with independent restart frames and a trailer of at most 1 MiB. Unsupported inputs retain normal FFmpeg handling. Discarded partial frames cannot be reconstructed. Jobs that exhausted their opening attempts before this change require a new import.

### Streaming speakers
The engine supports up to 20,000 seconds with its one-second embedding stride. The speaker pass reads the source twice, requires the original decoder and uses WASM. A failed speaker pass can be restarted from saved ASR. Intermediate speaker embeddings are not persisted. Word-level forced alignment and simultaneous ASR/speaker processing remain full-PCM features. The two speaker models must be available locally for offline use.

### ASR resumption and model availability
The four-attempt sequence applies to recoverable WebGPU inference failures with the independent recovery worker. Cancellation, storage, integrity and model download errors do not become transcript gaps. The original non-GPU route and decoder retry limits are unchanged. During a persistent gap, later transcript rows remain in local job metadata until ordered publication. A long unresolved tail can increase IndexedDB write costs. Speaker processing waits for the full text.

Base requires its own weights. A Tiny or Small cache does not satisfy a Base request. Hardware throughput and recognition accuracy depend on the device and audio.

### Download concurrency
During processing in the same tab, the radio selector sets the model for future jobs. Start manual model preparation when the tab is idle. A manual request waiting for another tab can be cancelled from the audio panel. Browser cache entries are profile-specific.

## Media import and recording enhancement

Drive needs a valid API key, browser CORS access and permission to download the public file. No OAuth, folder import or partial download recovery. A download can be cancelled and restarted. The browser manages Blob storage and may impose additional storage limits. The size limit does not guarantee every codec, duration or device is supported. Long recordings and full-size files still need device acceptance.

Enhancement is heuristic and evaluated per recognition window. Recognition accuracy improvements, including on quiet speech, have not been established by word error rate measurements.

## GigaAM

Single-thread WASM only. Multilingual v2 currently exposes RU and EN. The v4 model detects language automatically. Word boundaries are estimates from token emissions. Verify numbers, proper names and speaker changes manually. Large encoder initialization may exhaust browser memory. A failed storage write can leave an incomplete model that requires another download. Long meetings, peak RAM, speaker accuracy, direct browser CDN downloads and Edge acceptance remain unverified.

After clearing a model, queued jobs that use it will need a fresh download. Another idle tab may still hold its own in-memory session until released.

GigaAM phrase boundaries use punctuation and pauses of at least 1.5 seconds. Abbreviations and unusual punctuation can cause extra breaks. Previously downloaded files require a new export.

## Настройки вкладки

При запрете sessionStorage браузером настройки модели и логирования действуют до обновления страницы. После F5 применяются исходные значения.

## GigaAM v4 RNN-T · WebGPU

WebGPU может выполнять часть операций INT8 на CPU. При отказе устройства, ошибке создания сессии или зависании инициализации предусмотрен переход на WASM. Ускорение длинных записей и загрузка CPU не измерялись.

## Восстановление окон GigaAM v4

Автовозврат GigaAM v4 после запуска на WASM требует локально доступных весов. Интервалы между попытками составляют 1, 2, 4, 8, затем 16 сохранённых окон. При ручном выборе CPU автовозврат отключён. Во время параллельной обработки двух окон возможен рост потребления памяти.

## Параллельное распознавание GigaAM v4

Каждый Worker загружает свою сессию ONNX. На системе с 8 ГБ во время теста свободная системная память кратковременно опускалась до нескольких МБ. При нехватке памяти переключитесь на «Экономичную». Одновременная работа увеличивает конкуренцию за память и не гарантирует ускорения. Для сравнения используйте полное время записи, поскольку время вычислений отдельных окон перекрывается.

## Индикация окон

Наличие окон в параллельной очереди само по себе не означает сбой. Статус восстановления появляется при повторной попытке, пропуске или ошибке очереди.

- Auto stops on local CI failure. PR #134 failed Playwright at acceptance.spec.mjs line 376 on the WASM label. The desktop BAT loads the updater from remote main.

- Unconfirmed windows still require a retry within the existing attempt limits. Reload respects a paused queue. Recovery on the original device and recording is unverified.

- The Auto plan is a snapshot. Later changes on GitHub can invalidate it. PR titles and commit subjects are console-only in the summary.

- Auto can list package stages only when the release manifest and stage identities are verifiable. The plan is recalculated after each merge.

## GIGAAM-WINDOWS-UI
В исходном коммите `3f406328` строка была ограничена GigaAM v4 RNN-T; PR #134 временно отменён `7e3f8d0`, а PR #139 (`ba0d6173`) восстановил постоянный показ только для RNN-T. На текущем main JobRow совпадает с #139; последующее удаление строки для RNN-T не подтверждено. Кандидат распространяет индикацию на Multilingual v2. Реальное исчезновение на конкретной установленной сборке RNN-T требует проверки её SHA. Строка отражает только реально зарегистрированные окна, а не число запланированных воркеров.

## Current PERF-07 limitations
Browser heap pressure is only a main-thread JS heap signal and may be unavailable. No standard browser API reports whole-system free RAM or VRAM. A job-level restriction is deliberately sticky; a fresh run re-evaluates it. Model memory and real throughput still need local hardware measurements. Existing durable checkpoints are unchanged.

## PERF-07.1 limits
Two logical WebGPU sessions may use the same physical GPU. Hardware occupancy and free VRAM are not exposed by the browser; integrated/discrete adapter selection is advisory. Large v3 retains the prior conservative memory hint guard, and a failed optional session is not re-admitted in the same job. Real hardware acceptance pending.

## Current PERF-08 limitations
Logical dispatch overlap is not physical execution or utilization. JSON exports are unattested snapshots and repeated exports may duplicate observations. Device/workload equivalence is not inferred; external memory and text/speaker quality checks remain manual. Old logs without simultaneous-lane peaks retain unknown values.


## RM-01–03 — pooled ASR optimization (candidate)
Baseline 416.9 s ASR for 2319.9 s audio; speedup NOT MEASURED. Browser JS heap is not system RAM/VRAM; lookahead is bounded to one window and disabled under existing budget restriction. No model or speaker changes.

Idle auxiliary model sessions are retired at the pool tail when no more fresh windows remain, while preserving a CPU for a possible in-flight GPU retry. The primary is never retired by this rule.


## RM-04.1 — GigaAM phase observability (candidate)
Durations are wall-time, not operator assignment, GPU utilization or isolated CPU execution. Missing/failed windows are not inferred. The current GigaAM GPU worker still runs predictor and Joint on WASM; GPU residency and compatibility are future trials.


## RM-04.2 — opt-in GigaAM WebGPU compatibility probe (candidate)
A successful WebGPU session or requested strict option is not a verified operator placement map. Callbacks may be absent or delayed; graph failure can have shape/device/runtime causes and is not automatically an unsupported operator. Probe time is included in initialization and not comparable to normal ASR timing. Not tested on actual GPU.

## RM-04.3 — GPU-resident RNNT (candidate)
RM-04.2 hardware probe completed: GPU chaining and argmax matched synthetic checks, but Encoder and Joint failed requested strict CPU-fallback disablement. Resident placement does not prove all operators use the GPU. Per-token readback, graph dispatch and CPU/GPU synchronization may cost more than WASM. The new route falls back on initialization/execution failure, token/frame mismatch or a second paired window >20% and >150 ms slower. First two reference comparisons add extra work; compare actual route and timing. Encoder INT8 graph remains unchanged and is the dominant measured phase; hardware speed improvement is not established.

## RM-04.7 — Encoder precision and lane comparison (candidate)
FP16 model source is pinned to 8dc5855a691fb7f77081a46bf74c33980647c137, SHA-256 b2aa1f45e7ccbd414373c9e30b9dee0c2b1e87e40deb048df41bf834b1f27f96, 473611549 bytes (HF LFS pointer). Larger than INT8; loading two FP16 sessions may exhaust RAM or be slower. A short preflight is not accuracy or full-window acceptance. FP16 may change tokens; use new jobs rather than resume across precision trials. Download/init failure returns to INT8; runtime errors retain existing queue recovery. Base cache indicators/admission refer to INT8 files; FP16 is a separately cached optional file, removed by v4 model removal. No claim that all operators move to GPU or that FP16 improves speed.

## RM-04.8 — single reference pair (candidate)
RM-04.7 manual comparison protocol is retired. A 1 CPU + 1 GPU logical admission ceiling for GigaAM v4 is a focused window-tuning baseline, not a claim it is the fastest configuration. WebGPU may still execute CPU operators. CPU-only recovery, memory restrictions and other model policies remain intact; actual parallelism can be lower. FP16/resident paths are retained for future developer work but are not selected by URL flags. No new model downloads on normal launch.

## RM-04.9 — ONNX visibility limits (candidate)
ORT encoder.run includes graph execution/CPU fallback/transfer/synchronization and cannot be decomposed using JS wall time. CPU output getData can be virtually free because ORT already read back inside run; logical output bytes are not measured bus traffic. A fence after run measures remaining queue drain + host resolution, not total synchronization. ORT's WebGPU profiling callback may be absent on the pinned native/JSEP backend; raw durations are kept in native units and cannot be subtracted from wall time. Label sampled windows (profiling may alter latency); all other windows have no extra fence. CPU ORT enableProfiling/endProfiling exposes console profiling, not a reliable structured per-provider map in this build. If the callback is empty, future internal investigations should use isolated ORT profiling and Chromium trace/Windows ETW (GPUView or WPA) rather than infer CPU work from missing events. 2+2 is the current supported normal baseline, not a physical GPU count or guaranteed fastest policy. No changes to encoder graphs or codec/diarization.
