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

## PERF-06 — GPU resource policy (implementation candidate)

### PERF-06.1 — Adapter discovery
- Low-power is requested for eco and medium; max also requests high-performance when not capped by recovery. CPU-only models/explicit CPU routes do not wake a GPU.
- Probe records browser-reported vendor, architecture, device, description, fallback flag, limits and features. Adapter comparison is matching/different/unknown **reported information**, never a confirmed physical identity or proof of integrated/discrete GPU type.
- If the standard adapter is usable and physical distinction is unconfirmed, max retains the medium policy without a duplicate GPU benchmark. A distinct reported candidate can be selected by the existing bounded speed comparison; if the baseline is absent a usable high-performance candidate can be selected. Benchmark/cache are not proof of actual model throughput.

### PERF-06.2 — Adapter/device selection
- High-performance eligibility is derived from the existing ResourcePolicy and recovery cap. Both normal and recovery paths use the same policy.
- Whisper Base, Small and Large v3 configure the inference Worker before engine initialization. The pinned Transformers/ORT WebGPU session creation path supplies an explicit Worker-owned GPUDevice via the execution provider options; the same device is shared by the graph sessions within one ASR Worker. Record explicit binding only when the runtime reports it.
- GigaAM v4 RNNT binds its encoder to the Worker-owned device; decoder/joint remain CPU/WASM. Multilingual v2 is CPU/WASM only according to the existing model capability registry.
- A high-preference initialization/device failure falls back to low-power first and then CPU when needed; failed GPU allocations are released. Request preference is advisory, actual device creation and session initialization are separately observed.

### PERF-06.3 and PERF-06.4 — Parallel execution and integration
| Mode | CPU and GPU lane policy |
| --- | --- |
| Eco | One dedicated CPU inference lane (one WASM thread), at most one GPU ASR Worker; optional CPU lane only if memory and processor hints permit. GPU graphs may also contain CPU operations. |
| Medium | Existing fast CPU profile and low-power GPU preference; model-aware auxiliary WASM admission under memory/processor hints. |
| Max | Same CPU budgets as medium, eligible high-performance GPU candidate when the browser exposes evidence and the existing comparison justifies it; otherwise the same low-power policy. |

The browser WebGPU API has no reliable portable physical adapter identifier or enumeration that proves two distinct devices. Therefore **simultaneous iGPU+dGPU execution is deliberately not admitted**. The safe alternative is one preferred GPU Worker plus the existing CPU pool; no extra GPU Worker competes on a possibly identical physical GPU. No guarantee that high-performance is discrete or low-power is integrated. Mode changes are applied at committed boundaries and a pool drains before reinitialization. Capacity/processor hints are not measurements of free memory or utilization; adaptive admission is PERF-07.

### PERF-06.5 — Diagnostic JSON
- Existing resource, pool and checkpoint observations remain. New ASR compute observations record requested/effective mode, requested GPU preference, adapter probe, actual Worker device binding state, successful/failed inference counts by WASM/WebGPU lane, maximum observed logical GPU sessions, pool restrictions and bounded failure reasons. Live JSON separates initialized GPU sessions from currently active GPU windows. Counts refer to inference outcomes, not unique committed windows or per-operator placement.
- Existing permanent “Окна” UI row is unchanged. No physical GPU identity or CPU/GPU utilization is inferred.

### PERF-06.6 — Recovery
- A GPUDevice loss is observed and propagated to existing ASR retry handling. Explicit device-loss, allocation and availability failures retire the GPU Worker; the current uncommitted window and any reserved out-of-order windows are recovered through the existing durable ASR queue on WASM. GPU failure disables further GPU admission for that job when necessary.
- Failed optional CPU sessions are retired and parallel dispatch drains. Continue with the remaining primary resource through the existing queue. The coordinator remains the sole owner of checkpoint writes and contiguous result publication.
- Recovery limits, storage integrity checks, cancellation and Worker retirement protection remain in force. A CPU-only allocation failure can still require resume after memory is freed; completed checkpoints are preserved.

### Acceptance
Implementation candidate for Alexander's local pipeline. No tests, typecheck, lint, HTML build, GitHub Actions or local CI execution performed by the assistant per request; no local CI/CD scripts changed. Browser/driver/device binding and real model performance have not been verified on hardware. In particular, the pinned Whisper runtime must report session-ready explicit-device binding in the local diagnostic JSON; physical iGPU/dGPU identity and simultaneous independent dual-adapter compute remain unconfirmed by design. Do not equate this implementation with verified PERF-06 acceptance. PERF-07 follows after local verification.

## PERF-07 — adaptive budgets (current performance plan)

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
