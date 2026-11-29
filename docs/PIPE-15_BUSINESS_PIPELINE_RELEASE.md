# PIPE-15 — Business Pipeline Release Candidate

Release ID: BUSINESS-PIPELINE-001.
Audit base: main c60d3f028246cfef9de115becd2ff1380d527356.
Status: integration candidate reconciled with main. The original audit, dependency decision and proposed hardware gates are recorded below. The release PR manifest pins the current base and integrated head.

## Reconciliation with main

The integration brings in `f951614`, which already contains DEC-FRAME-001 (#76), the later engine changes and PARALLEL-01. FFmpeg frame recovery uses the durable decoder retry reservation. PCM, window plans and reusable artifacts retain the decoder profile and recovered sample-count identity. ASR dispatch timing feeds cumulative observability once per actual model call. The static window-progress view retains PIPE queue priorities and diagnostics.

The default BAT installs the checked merge commit as `dist/iScribe.html`. Hardware acceptance remains open and uses the installed revision.

## Integration inventory

All stage heads below were checked through the GitHub PR API. They form an unbroken stack from the audited main. The release branch will preserve stage ancestry, not squash it. PIPE-15 adds integration review and a correction to ASR dispatch telemetry: window-attempt is a pre-dispatch reservation event; asr-dispatched now records the initialized backend immediately before the actual model invocation, after any recovery preparation. These are counts of calls, not successful kernels or GPU utilization. No new dependency, decoder mode, model default or workflow change is introduced.

| Stage | PR | Head at audit |
| --- | --- | --- |
| PIPE-00 | #77 | 902229d06c2bd422d9c6304e1c6d3d56206e135c |
| PIPE-01 | #78 | d2e5446bd687167ee077777fb4f9b0dadd5d3ca1 |
| PIPE-02 | #79 | a6073436e26d64c87da413117f82a042aa19c830 |
| PIPE-03 | #80 | 95d3a10348429b7791b6148ab160f1021e9d6c33 |
| PIPE-04 | #81 | eefe2fc77db68969ef058dff103ce3672def60cf |
| PIPE-05 | #82 | 9761bf76153c70b3535421e8d40e8ac049e1caef |
| PIPE-06 | #83 | f648df0ea197ae574c9117dd91929187ae8879b8 |
| PIPE-07 | #84 | 3d812d70bbe0e3543f83e529840e555dd178629d |
| PIPE-08 | #85 | 3536369f7810f0ef84d986b1a2d40d1108b33ad0 |
| PIPE-09 | #86 | b4955d18f89ff07aee84af84b73738f5292fd260 |
| PIPE-10 | #87 | 036147ff9d5f9d9382ef11c7fac3c72f4e7699a4 |
| PIPE-11 | #88 | 215b1251e301db9ac46d02fc6e207fb4d000ae09 |
| PIPE-12 | #89 | ae7304389999aabf5eee9adcf93ba46596ccd02c |
| PIPE-13 | #90 | 12babe2282080ca7f116428c6421645fc7b89a4c |
| PIPE-14 | #91 | be5b5c41335ed08cd86e75b1a912867e60c63a7c |

PIPE-15 and integration head are recorded in the final PR manifest, not in this commit (no self-referential SHA). Previous stage isolated helper smoke results are historical; they are not an integrated TypeScript/CI pass. Current environment checks: git ls-remote failed Could not resolve host github.com; npm ping failed EAI_AGAIN registry.npmjs.org. GitHub connector read/write is available. Full project checkout/install/test/build and actual hardware NOT TESTED. Static review is selective, not an exhaustive audit. No Actions dispatch, production deploy or main update.

## Blocking dependency: DEC-FRAME-001 (#76)

Open independent manifest-ready PR #76 head b5b9fe228e039ad676ef7bb8df9c2c9aaa1e99ae. It changes strict full-route FFmpeg recovery for the user's previously failing recording. GitHub compare reports 12 overlapping files with the PIPE stack: docs/KNOWN_ISSUES.md, docs/PROJECT_STATUS.md, docs/TEST_MATRIX.md, src/JobRow.tsx, src/decoderDiagnostics.test.ts, src/ffmpegDecoder.ts, src/jobRunner.test.ts, src/jobRunner.ts, src/jobStore.ts, src/jobStoreV2.test.ts, src/jobTrace.ts, src/jobs.ts. File overlap is not proof of line conflicts. It is not included in this release. PIPE-01 is diagnostic-only and does not resolve damaged-frame recovery. Prior agreement (PIPE-00/01): independently accept or reject #76; do not silently merge it or switch decoder profile. If accepted, integrate #76 through local acceptance, reconcile the release candidate with the resulting main, resolve overlapping behavior (single durable retry, correct PCM identity including recovered expected sample count, actual sample drift guards, diagnostics, old job compatibility), regenerate all manifest SHAs. If rejected, document explicit decoder policy and actual paired evidence; strict decoder remains and may fail original recording. Do not mark the release ready before this decision.

## Required local checks (stable launcher)

Use the existing Windows BAT/PowerShell v7 from main, not a script from the candidate. CI/Pages workflow definitions stay manual-only and unchanged. Main remains authoritative; no unrelated PR merge. Required local gates are npm ci, typecheck, lint, Vitest, Chromium Playwright, standalone and web build, release preflight and offline browser suite per stable script. Do not skip tests or weaken assertions. The script tests the exact integration commit and can push main after successful mandatory checks; it is not a test-only launcher. A draft final PR is deliberately excluded. Keep it draft until decoder dependency is reconciled, then verify actual base and every stage head is an ancestor, update the single-line manifest and mark non-draft. Use explicit PR selection and exact SHA; stop on conflicts or stale base. After code acceptance, distinguish exact commit and actual installed HTML from production/hardware acceptance. No automatic Pages deployment.

## Real-device acceptance (separate from mocked CI)

Record tested commit, actual standalone dist/iScribe.html hash, browser/version, selected model/language, route/backend as reported, selected performance mode, cold/warm cache. Keep original recordings and transcript locally; export only privacy-reviewed diagnostic JSON. Results must be actual, not synthetic substitutes.

| Gate | Test | Required outcome |
| --- | --- | --- |
| T01 | Short RU and EN | Valid PCM, complete windows, usable TXT |
| T02 | 12:18 / earlier segment 2 stall | Finish or controlled classified stop; no silent hang or duplicate windows |
| T03 | 35:38 full PCM | Complete ASR and requested speaker pass; preserve plain text on speaker failure |
| T04 | 63:54 / 146.5 MB / earlier segment 41 stall | Complete streamed ASR or controlled classified stop; no false claim of streamed speakers |
| T05 | Actual damaged-frame reference | Compare PIPE-01 A/B/C/D with identical settings; choose #76 policy on sample/duration/content evidence |
| T06 | Silence/noise | No silent truncation; empty result warning, no empty automatic TXT |
| T07 | Multiple speakers | Annotate ground truth, compare DER/word assignment coverage and errors; unknown speaker explicit |
| T08 | Decoder failure | Durable bounded retry, queue progresses or explicit safety pause |
| T09 | ASR mid-window failure | Two reservations at most, committed prefix intact |
| T10 | Reload after committed window | Resume exact checkpoint without duplicated committed text |
| T11 | RAW invalid / failed durable publication | Preserve RAW and prior committed text; no hidden inference replay |
| T12 | Five queued jobs incl. one failed, priorities and pause | Nonpreemptive FIFO within priority; persisted pause/reload and failure isolation |
| T13 | WebGPU unavailable | Actual engine fallback evidence, not assumed GPU usage |
| T14 | Re-export and download fault | No neural calls for repeat TXT, UTF-8 output, actual file verified separately |
| T15 | Ten sequential jobs and repeated resume | Record external OS RAM/VRAM, RTF, worker lifecycle and quota behavior; no unbounded growth claim without measurements |

All real-device gates NOT TESTED. For a known-good reference set, goal 100% complete jobs and no missing/duplicate committed windows, no infinite retries; a controlled error is not equivalent to successful transcription. Compare paired WER using scripts/pipe09-compare.mjs, manual hallucination and word timing/DER annotation, and memory/RTF baseline before setting speed or quality thresholds. Optional Silero VAD, adaptive segmentation, Wav2Vec2 alignment and word speakers remain opt-in and full-PCM only. No stream diarization, batch ASR, unsupported engine options or guaranteed memory gains. Old IndexedDB v1/v2 -> v3 migration requires tests; an older v2 build cannot open a v3 DB, do not delete browser data as a rollback strategy. Preserve source, text, logs and checkpoints locally.

## Release decision

- Stage implementation / Git history: prepared, verify exact ancestry after integration.
- Decoder dependency: BLOCKED pending #76 decision and reconciliation.
- Full local code CI: NOT TESTED.
- Actual models and device acceptance: NOT TESTED.
- Main merge and publication: NOT AUTHORIZED BY THIS DOCUMENT.
- Final release candidate remains draft; no automatic main integration. A successful local test is necessary, not a claim of real model quality.
