# PLAN-D — Whisper Small / CPU Speakers

## Priority
One Whisper Small (WebGPU on target device), CPU PCM preparation and q8/WASM Speakers. Retain the single standalone HTML and checkpoints. Two Whisper instances and Tiny benchmarking are optional research, not a release prerequisite.

## D-01 — Baseline and telemetry
Current main was 202c7911457cf6d26ebcacb627c4e0c3c54710aa. MEM-01 on a 738.072 s recording: 30/30 ASR, 225 text rows; 59/59 raw speaker intervals rejected; 461.36 s ASR, 430.44 s speaker inference; 925.57 s elapsed. Sequential: executeAudio awaits runAsr before diarization; manager.diarize calls disposeAsr. Full PCM prepared in advance; lookahead is streamed-only, and streamed diarization is currently unavailable. No claim of overlapped execution.

D-01 records exclusive rejection counts and independent alternate-field hints in speaker-alignment.speakerTurnShape (raw labels and interval values excluded). No automatic label/time conversion. Adds PCM-ready/dispatch/result timeline markers and optional Worker JS heap samples. Worker heap scope depends on browser exposure, not ORT/native allocation. Existing logs remain compatible. Optional Windows audit:
`powershell.exe -NoProfile -File .\scripts\iScribe-Memory-Profiler.ps1 -IncludeSystemProcesses`
Use an approved local execution policy. The extra audit includes top 20 processes by private working set, names/PIDs, pool/standby memory, CPU utilization and pagefile allocation; review names before sharing. All-process aggregate private working set is not all physical memory; counters overlap; optional sampling cost in collectionMs.

## D-02 — Fix speaker result contract
Inspect actual engine output contract and rejection histogram. Only normalize confirmed formats/units; do not infer speaker identities or assign unknowns. Keep valid ASR text and checkpoints. Test malformed, mixed, zero/all-invalid, actual sample and resume. If interpretation changes, address saved raw artifacts explicitly without invalidating ASR. Compare against human-labeled audio where available.

## D-03 — Resource-gated overlap
Keep one ASR model; isolate speaker lifecycle, cancellation and progress from ASR. Full PCM available before ASR; no repeated MP3 decode. Avoid concurrent initialization under memory pressure. Speakers should use one independent WASM worker only when measured headroom is sufficient. Standalone WASM currently single-threaded. Defer/disable overlap if resources unknown or low; preserve sequential fallback. No change to model IDs, provider policies, checkpoint ordering, or speaker identity clustering. Add bounded CPU preparation/ready queue only if measured starvation exists. Distinguish PCM preparation from Whisper encoder inference; no assumption that encoder is a CPU stage.

## D-04 — Optimize and validate
Use identical recording/model/settings, fresh job, same render/visibility, warm cache; run sequential control and opt-in overlap at least three times each. Compare elapsed, ASR RTF, p50/p95 window latency, speaker stage timing and valid/labeled coverage, peak private working set, available RAM, page reads and cancellation/recovery. Require 30/30 durable windows, ordinary TXT regardless of speaker failure, correct speaker labels where evidence supports them, no duplicate segments, no increased failure rate, and reproducible speed improvement. If slower or memory pressure rises, default to sequential. Hardware acceptance separate from mocked tests.

## Optional research — no second Whisper in release
Measure existing backend comparison and separate CPU run (same model and audio, actual selected backend), model init and resident memory; distinguish dedicated/shared GPU memory and private physical working set from commit. Evaluate shared weights only after main pipeline passes. No scheduling or initialization of extra Whisper added in D-01.

## Acceptance D-01
Use standard local BAT, mandatory gates; no Actions dispatch. Open `dist/iScribe.html#memory-profile=1`. Run fresh 30-window job (Small, ru, max, Speakers on). Export diagnostics even if speakers invalid. Collect external JSONL with audit if possible, with baseline and 120 s idle. Check speaker-alignment event has reason counts summing to total excluding alternate hints; no labels/raw audio. Confirm worker heap can be null and system audit is optional. Windows script and CI/hardware gates NOT TESTED in connector environment.