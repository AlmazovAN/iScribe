# PERF audit and implementation status

## Confirmed baseline
- Five ASR IDs: whisper-base, whisper-small, whisper-large-v3, gigaam-v4-rnnt, gigaam-multilingual-v2.
- Existing GigaAM pool admission was restricted to v4 RNN-T. Auxiliary CPU sessions are initialized sequentially, with cache and recovery guards.
- Multilingual currently uses WASM; GigaAM runtime configures one WASM thread. A thread is not a worker.
- executionProfile maps medium to max; recovery caps reduce effective profile.
- WebGPU adapter preference is not proof of physical GPU identity or simultaneous iGPU/dGPU execution.
- Diagnostic export already has structured bounded events and resource observations.

## PERF-03 progress
Central model capability registry, diagnostic export and pool admission lookup added. Existing execution semantics retained. Registry describes current implementation, not theoretical model support.

## Remaining
Separate requested mode/device intent from effective execution profile without reducing medium CPU throughput; centralize backend admission; record requested/allowed/initialized/active workers and restriction reasons, actual threads and adapter evidence. Do not infer unknown observations. Preserve checkpoint/recovery and privacy.
PERF-04 GigaAM, PERF-05 Whisper, PERF-06 GPU, PERF-07 adaptive budgets, PERF-08 acceptance.
Tests authored for registry; local CI not run. No Actions dispatch. No direct merge to main.

## PERF-03 implementation checkpoint
GPU intent is now separately reported (medium integrated-preferred, max discrete-eligible); physical adapter routing remains PERF-06. Existing CPU throughput and recovery behavior unchanged. Pool admission and auxiliary registration, ready, failure and cancellation request events are exported in bounded v2 JSON; live active windows and registered lanes are exported separately. Cancellation request is not proof of disposal. Registry and export regression tests authored, not run. Remaining full cross-model scheduler integration and physical worker/thread measurements belong to subsequent stages. Draft integration PR must not be auto-integrated before PERF-08 and local CI.

## PERF-06.2 checkpoint
Explicit low-power preference for eco/medium and maximum fallback; high-performance remains gated by existing benchmark selection. Preference reaches Whisper worker ONNX WebGPU configuration and GigaAM v4 adapter/device creation. Multilingual GigaAM remains WASM. Preferences are advisory, not physical adapter identity. Actual Whisper device binding and independent dual-adapter sessions are not verified; PERF-06 remains open. No tests or CI run; local pipeline owned by user.
