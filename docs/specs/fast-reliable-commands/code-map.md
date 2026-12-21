# Code map for Fast, reliable commands

Record the files that prove important during execution. The [technical contract](technical.md) and phase instructions identify the initial callers.

## Introduced by this spec

| File | Role | Phase |
|---|---|---|
| `skills/spec/tools/runtime/codex/daemon-selection.ts` | Reuse a proven CLI and socket selection for document publication | 1 |
| `skills/spec/tools/tests/planning-save.ts` | Exercise refusal, recovery, push count and remote readback in the packaged author fixture | 1 |

## Existing files touched

| File | Why we care | Ledger |
|---|---|---|
| `skills/spec/tools/runtime/codex/ordinary-planning.ts` | Author scope and the last check before dispatch | [Attempts](ledger/decision-effect-ownership.md) |
| `skills/spec/tools/runtime/codex/probe.ts` | Select and connect before reading the current caller. Recovery stops before writer admission. | |
| `skills/spec/tools/runtime/codex/desktop-caller.ts` | Verify a single metadata read against the app process and writable transcript | |
| `skills/spec/tools/core/run.ts` | Bound discovery through process exit and pipe drain | |
| `skills/spec/tools/tests/pilot-workspace.git.test.ts` | Runs the packaged author fixture in `tests/ordinary-planning.ts` for phases 1, 2 and 4 | |
| `skills/spec/tools/publish/snapshot.ts` | Source commit and actual selected paths | [Attempts](ledger/decision-effect-ownership.md) |
| `skills/spec/tools/workspaces/coordination.ts` | Overlapping writers and cleanup on exit | [Restart](ledger/gotcha-interrupted-writer.md) |
| `skills/spec/tools/runtime/codex/ordinary-crew.ts` | Discovery, dispatch and revalidation | [Restart](ledger/gotcha-interrupted-writer.md) |
| `skills/spec/tools/crew/ordinary-recovery.ts` | Second capacity decision after a worker appears stopped | [Attempts](ledger/decision-effect-ownership.md) |
| `skills/spec/tools/runtime/codex/record-status.ts` | Existing offline Git policy for phase 5 | |

## External references

- [Codex daemon selection](https://github.com/openai/codex/blob/rust-v0.179.0/codex-rs/app-server-daemon/src/lib.rs#L371-L394)
- [Control socket](https://github.com/openai/codex/blob/rust-v0.179.0/codex-rs/app-server-transport/src/transport/mod.rs#L55-L80)
- [Server version probe](https://github.com/openai/codex/blob/rust-v0.179.0/codex-rs/app-server-daemon/src/client.rs#L34-L74)
- [Original investigation](../../journals/2026-12-20-overseer-coordination-and-command-timeouts.md)
