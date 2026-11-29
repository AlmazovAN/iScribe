# MEM-01 — Memory Profiler

Status: implementation candidate, Windows / real hardware / CI NOT TESTED. Base f3ecb4b99876358b8e4e2acd5170b843a47d46c0. No ASR model/provider/dtype or checkpoint changes.

## Reproduce the baseline (one recording, Whisper small / ru / max / Speakers enabled)

1. Close the browser and its background processes normally (do not kill other applications or clear model cache). Open PowerShell in the repository and run:
   `powershell.exe -NoProfile -File .\scripts\iScribe-Memory-Profiler.ps1`
   Allow ~15 s baseline. The script does not change policy, install anything, or upload data. If corporate policy blocks execution, use an approved local procedure.
2. Open the same browser, wait ~15 s, then open the locally built `dist/iScribe.html#memory-profile=1` (append the fragment to the file URL; combine with other fragment settings using &). Keep one tab and no other workloads. The current-page profile starts at app initialization, not script loading. Do not reload or close the tab before export.
3. Wait ~15 s, import the same 30-window audio, wait ~15 s, run the job. Keep visible/static render mode consistent; do not intentionally change visibility or resources. Cold model session, warm cache; do not delete cached weights. Allow ASR and Speakers to finish or fail normally.
4. Wait at least 120 s after completion to observe idle model lease and residual memory; export the normal diagnostic JSON (contains optional memoryProfile). Stop the PowerShell collector with Ctrl+C. Keep the system JSONL and app JSON together; do not publish audio/transcripts. For additional post-close observation, export first, then close the browser, wait ~15 s and stop collection.
5. Join by epoch milliseconds (app memoryProfile.points[].atMs and system JSONL atMs; nearest sample, report actual time gap). Compare pre-browser, browser idle, app, file, FFmpeg creation/ready/output/termination, engine initialization/ready, checkpoints 1/10/20/30, ASR termination, speaker preparation/search/assignment and post-run idle. Preserve failed trials. Compare identical stages across runs. Do not interpret one rising sample as a leak.

## Data semantics

- Main heap: optional Chromium performance.memory, not all browser JS or native memory. Periodic samples are best effort and may be throttled; lifecycle events use host clock. Timeline ring keeps 8192 events, reports dropped count; worker events arrive asynchronously; sort by timestamp for correlation. Page-session scope includes other jobs if run in same tab; use one job per baseline.
- Worker lifecycle: engine/FFmpeg creation and terminate requests (not native memory reclamation). Runtime copy request and worker receipt give actual embedded binary size, not ORT heap size. FFmpeg HEAPU8 size is sampled at ready/output if exposed; null means unavailable.
- File bytes / PCM bytes are logical sizes, not allocated/resident memory. Model progress totals are engine-reported; ONNX HTTP Content-Length is only declared file length when identity encoding/whole response, not guaranteed model size, cache occupancy, or transfer. Header events may repeat; do not sum them as unique files. Speaker progress milestones are not proof of precise individual model-load times; ready events only for explicit preload.
- Decoder-window: peak per-forward KV output footprint by location, based on tensor dtype and dims, deduplicated by wrapper identity within a call. No tensor data read, no GPU readback, no retained references; aliases across wrappers may overcount, null bytes indicate unsupported metadata. GPU and CPU peaks may be at different calls, counts are separate peaks, not simultaneous live global tensor totals. No inference calls = unavailable. ORT linear memory and allocator internals and true GPU residency remain unavailable via this instrumentation. Existing cacheGpuTensors/cacheCpuTensors are cumulative operations, never live counts.
- Windows collector: all recognized browser processes, not the iScribe tab; Private Bytes (commit) and Working Set (resident pages, shared pages may duplicate) are different. GPU per-process dedicated/shared/committed WDDM counters are optional and can include multiple adapters; do not add them to RAM or each other. PageFileUsage is allocated pagefile usage, not paging rate; PagesInputPerSec includes hard faults from mapped files. Missing counters = null, not zero. Sampling is nominal 1 s; collectionMs reports overhead, actual interval can be longer.
- Browser profile is opt-in and in memory, not persisted in IndexedDB. No changes to app queue, model selection, recovery or checkpoints. MEM-02 must investigate missing internals and distinguish cached/retained allocation from a leak; MEM-01 is not evidence that dual Whisper fits.

## Acceptance

- Mandatory local pipeline gates from AGENTS.md; new Vitest covers bounded buffer, opt-in and shape-derived sizes without accessing tensor data.
- Real Windows collector smoke: JSONL valid, UTC sequence increasing; no browser processes baseline; unavailable GPU metrics remain null; Ctrl+C flushes.
- Real iScribe smoke: profile absent by default; opt-in export includes memoryProfile, worker lifecycle including recovery, FFmpeg sizes, model progress, window markers and decoder observations. Confirm no audio/text/filename/URL in new fields.
- Real 30-window comparison with old baseline and same workload: ASR checkpoint coverage unchanged, no new failures, report overhead, compare transcript separately using local artifacts. Speakers issue in baseline (59 invalid turns) is independent, not fixed here. Do not claim hardware acceptance until tested.
