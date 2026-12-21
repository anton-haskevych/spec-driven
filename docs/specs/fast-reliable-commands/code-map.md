# Code map for Fast, reliable commands

Record the files that prove important during execution. The [technical contract](technical.md) and phase instructions identify the initial callers.

## Introduced by this spec

| File | Role | Phase |
|---|---|---|
| `skills/spec/tools/core/local-git.ts` | Keep synchronous and asynchronous Git reads offline | 5 |
| `skills/spec/tools/plan/progress.ts` | Validate plan coverage and report missing, cached and queued evidence | 5 |
| `skills/spec/tools/tests/local-progress.test.ts` | Check local scope, table transport, queued work and stale defaults | 5 |
| `skills/spec/tools/doctor/file-selectors.ts` | Parse named validation selectors for dispatch and author discovery | 4 |
| `skills/spec/tools/doctor/file-check.ts` | Share local plans and keep file and joined graph views separate per check | 4 |
| `skills/spec/tools/tests/planning-validation.ts` | Compare packaged author results before and after repair on both hosts | 4 |
| `skills/spec/tools/tests/doctor-discovery.test.ts` | Check an author under a competing lease and missing peer evidence | 4 |
| `skills/spec/tools/publish/save.ts` | Coordinate the original author save, snapshot and local merge | 2 |
| `skills/spec/tools/publish/save-attempt.ts` | Reserve a branch generation and retire only its verified interrupted writer | 2 |
| `skills/spec/tools/publish/save-send.ts` | Verify the exact push and distinguish acceptance from later content | 2 |
| `skills/spec/tools/publish/save-scope.ts` | Bind the checkout, destination, caller and permitted paths | 2 |
| `skills/spec/tools/tests/save-restart.ts` | Race two packaged authors, exit after acceptance and verify crew admission | 2 |
| `skills/spec/tools/runtime/codex/crew-request.ts` | Selects the ordinary crew command | 3 |
| `skills/spec/tools/runtime/codex/worker-rpc.ts` | Reports the failed worker method and elapsed time | 3 |
| `skills/spec/tools/runtime/codex/worker-status.ts` | Separates observation, shutdown and confirmation | 3 |
| `skills/spec/tools/runtime/codex/worker-inputs.ts` | Reads ordered inputs across pages | 3 |
| `skills/spec/tools/runtime/codex/worker-message-receipt.ts` | Reserves one input and verifies later delivery | 3 |
| `skills/spec/tools/crew/worker-followup.ts` | Keeps unresolved or changed delivery from freeing a slot | 3 |
| `skills/spec/tools/runtime/codex/daemon-selection.ts` | Reuse a proven CLI and socket selection for document publication | 1 |
| `skills/spec/tools/tests/planning-save.ts` | Exercise refusal, recovery, push count and remote readback in the packaged author fixture | 1 |

## Existing files touched

| File | Why we care | Ledger |
|---|---|---|
| `skills/spec/tools/runtime/claude/paired-observation.ts` | Check protection before ordinary local status and list interpolation | [Results](research/phase-5/2026-12-20-5.1-results.md) |
| `skills/spec/tools/runtime/codex/ordinary-context.ts` | Choose checkout or newer cached documents while retaining the checkout queue | |
| `skills/spec/tools/commands/observe.ts` | Separate named local status from project-wide validation | |
| `skills/spec/tools/commands/list.ts` | Preserve table locality and validate fallback coverage | |
| `skills/spec/tools/board/load.ts` | Check local base and workspace plan coverage before rendering | |
| `skills/spec/tools/runtime/codex/ordinary-planning.ts` | Author scope and the last check before dispatch | [Attempts](ledger/decision-effect-ownership.md) |
| `skills/spec/tools/runtime/codex/probe.ts` | Select and connect before reading the current caller. Recovery stops before writer admission. | |
| `skills/spec/tools/runtime/codex/desktop-caller.ts` | Verify a single metadata read against the app process and writable transcript | |
| `skills/spec/tools/core/run.ts` | Bound discovery through process exit and pipe drain | |
| `skills/spec/tools/tests/pilot-workspace.git.test.ts` | Runs the packaged author fixture in `tests/ordinary-planning.ts` for phases 1, 2 and 4 | |
| `skills/spec/tools/commands/doctor-file.ts` | Contain each selector and report problems in requested order | [Comparison](research/phase-4/2026-12-20-4.1-measurements.md) |
| `skills/spec/tools/runtime/codex/verify-session.ts` | Restrict the file discovery shortcut to the matching planning author | |
| `skills/spec/tools/hooks/spec-file-check.ts` | Keep errors-only edit feedback for the shared checker | |
| `skills/spec/tools/publish/snapshot.ts` | Source commit and actual selected paths | [Attempts](ledger/decision-effect-ownership.md) |
| `skills/spec/tools/workspaces/coordination.ts` | Overlapping writers and cleanup on exit | [Restart](ledger/gotcha-interrupted-writer.md) |
| `skills/spec/tools/runtime/codex/ordinary-crew.ts` | Discovery, dispatch and revalidation | [Restart](ledger/gotcha-interrupted-writer.md) |
| `skills/spec/tools/crew/ordinary-recovery.ts` | Second capacity decision after a worker appears stopped | [Attempts](ledger/decision-effect-ownership.md) |
| `skills/spec/tools/runtime/codex/record-status.ts` | Existing offline Git policy for phase 5 | |
| `skills/spec/tools/runtime/codex/worker-message.ts` | Rechecks controller, assignment and claim before delivery | [Attempts](ledger/decision-effect-ownership.md) |
| `skills/spec/tools/crew/close-out-run.ts` | Verifies a merged PR after the worker releases its claim | [Measurements](research/phase-3/2026-12-20-3.1-measurements.md) |

## External references

- [Codex daemon selection](https://github.com/openai/codex/blob/rust-v0.179.0/codex-rs/app-server-daemon/src/lib.rs#L371-L394)
- [Control socket](https://github.com/openai/codex/blob/rust-v0.179.0/codex-rs/app-server-transport/src/transport/mod.rs#L55-L80)
- [Server version probe](https://github.com/openai/codex/blob/rust-v0.179.0/codex-rs/app-server-daemon/src/client.rs#L34-L74)
- [Original investigation](../../journals/2026-12-20-overseer-coordination-and-command-timeouts.md)
