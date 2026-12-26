# Code Map for Cloud Worker Choice

Record the files a new contributor needs to navigate this change as each phase lands.

## Introduced by this spec

| File | Role | Phase |
|---|---|---|
| `skills/spec/tools/crew/rules/refill.ts` | Validates the saved request, interprets legacy counts and checks a fill against its destination. | phase 3 |
| `skills/spec/tools/tests/cloud-refills.test.ts` | Drives the picker and tick with a private hub, simulated lanes and injected provider calls. | phase 3 |
| `skills/spec/tools/commands/crew/worker-needs.ts` | Builds current quiet notices and identifies each quiet period for foreground delivery. | phase 2 |
| `skills/spec/tools/crew/rules/cloud-destination.ts` | Resolves a cloud request and checks failed assignments and cancelled moves. | phase 2 |
| `skills/spec/tools/commands/crew/cloud-profile.ts` | Keeps the requested profile across retries and reports unavailable hosts. | phase 2 |
| `skills/spec/tools/tests/cloud-destination.test.ts` | Drives both request paths, competing requests, holds and takeover. | phase 2 |
| `skills/spec/tools/runtime/codex/cloud-host.ts` | Starts and resumes the verified thread and targets an attached turn. | phase 1a |
| `skills/spec/tools/runtime/codex/cloud-turn.ts` | Decodes streamed evidence from one owned CLI process. | phase 1a |
| `skills/spec/tools/tests/cloud-contract.test.ts` | Runs the same recovery, answer and delivery case for both providers. | phase 1a |
| `skills/spec/tools/tests/codex-cloud-approval.test.ts` | Tests the approval, wake and stop paths through an isolated hub. | phase 1a |
| `skills/spec/tools/crew/prepare-cloud-branch.ts` | Prepare the lane and check the selected commits and claim on origin. | phase 4 |
| `skills/spec/tools/tests/cloud-lane.ts` | Isolated crew, real lane placement, injected terminal and delivery fixture. | phase 4 |
| `skills/spec/tools/tests/cloud-in-hub.ts` | Test a crew with an isolated hub, first-parent history and injected provider replies. | phase 1 |

## Existing files touched

| File | Why we care | Ledger |
|---|---|---|
| `skills/spec/tools/commands/crew/cloud-filling.ts` | Counts occupied workers across providers and restricts cooldown evidence to the selected profile. | `ledger/decision-cloud-destination.md` |
| `skills/spec/tools/commands/crew/worker-hosts.ts` | Registers both cloud hosts for named launches and moves. | `ledger/decision-codex-cloud-turns.md` |
| `skills/spec/tools/crew/rules/cloud-times.ts` | Distinguishes Claude timeouts from a Codex worker that needs a notice and keeps its claim. | `ledger/decision-quiet-codex-worker-asks-the-person.md` |
| `skills/spec/tools/commands/crew/tick-crew.ts` | Saves pending quiet notices across background passes and displays them once in the foreground. | `ledger/decision-quiet-codex-worker-asks-the-person.md` |
| `skills/spec/tools/commands/crew/cloud-moves.ts` | Prioritizes explicit moves in preview and dispatch. | `ledger/decision-cloud-destination.md` |
| `skills/spec/tools/crew/crew-store.ts` | Persists bindings, raises the writer minimum and projects provider evidence for the board. | `ledger/decision-cloud-destination.md` |
| `skills/spec/tools/crew/actions/launch.ts` | Saves the native receipt before acceptance. | `ledger/decision-codex-cloud-turns.md` |
| `skills/spec/tools/crew/cloud-observer.ts` | Binds evidence to the current attempt and reads the worker branch. | `ledger/decision-codex-cloud-turns.md` |
| `skills/spec/tools/commands/crew/cloud-steps.ts` | Both launch paths publish, read phase text and verify the worker branch here. | `ledger/decision-cloud-launch-base.md` |
| `skills/spec/tools/crew/actions/launch-cloud.ts` | Worker attribution and cloud observation start at the same commit. | `ledger/decision-cloud-launch-base.md` |
| `skills/spec/tools/crew/cloud-brief.ts` | Eligibility, starting revision and merge checks. | `ledger/decision-cloud-launch-base.md` |
| `skills/spec/tools/tests/cloud-launch.git.test.ts` | Exercises withdrawal, lost replies and delivery through the crew. | `ledger/decision-cloud-launch-base.md` |
| `skills/spec/tools/runtime/worker-host.ts` | Defines the native operations and the complete interface used by the crew. | `ledger/decision-one-cloud-lifecycle.md` |
| `skills/spec/tools/crew/worker-ports.ts` | Binds the account and composes the branch observer in `hostIn`. | `ledger/decision-one-cloud-lifecycle.md` |
| `skills/spec/tools/crew/actions/tick.ts` | Shares admission and launch across named and automatic work. | `ledger/decision-one-cloud-lifecycle.md` |
| `skills/spec/tools/crew/actions/message.ts` | Saves the message and its first possible delivery point before issue. | `ledger/gotcha-cloud-delivery-evidence.md` |
| `skills/spec/tools/crew/rules/cloud-report.ts` | Checks confirmations in branch order for lookup, carry and handover. | `ledger/gotcha-cloud-delivery-evidence.md` |
| `skills/spec/tools/tests/cloud-observer.test.ts` | Exercises the composed host through injected launch and reply calls. | `ledger/decision-one-cloud-lifecycle.md` |

## External references

- [Codex CLI evidence and limitations](research/2026-12-25-wave-2-codex-turns-and-recovery.md)
