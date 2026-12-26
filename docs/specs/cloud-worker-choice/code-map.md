# Code Map for Cloud Worker Choice

Record the files a new contributor needs to navigate this change as each phase lands.

## Introduced by this spec

| File | Role | Phase |
|---|---|---|
| `skills/spec/tools/crew/prepare-cloud-branch.ts` | Prepare the lane and check the selected commits and claim on origin. | phase 4 |
| `skills/spec/tools/tests/cloud-lane.ts` | Isolated crew, real lane placement, injected terminal and delivery fixture. | phase 4 |
| `skills/spec/tools/tests/cloud-in-hub.ts` | Test a crew with an isolated hub, first-parent history and injected provider replies. | phase 1 |

## Existing files touched

| File | Why we care | Ledger |
|---|---|---|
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
