# Code map

Paths below start at `skills/spec/tools/`.

## Introduced by this spec

| File | Role | Phase |
|---|---|---|
| `crew/ordinary-capacity.ts` | Count uncovered executions and reservations, separately from historical holds | 1 |
| `crew/independent.ts` | Reserve targeted starts and connect standalone claims to release | 1 |
| `crew/ordinary-picks.ts` | Apply outstanding work before limiting lanes and recover proved receipts | 1 |
| `runtime/claude/job-inventory.ts` | Read participating job metadata from Codex without starting Claude | 1 |

## Existing files touched

| File | Why we care | Ledger |
|---|---|---|
| `runtime/legacy-writer.ts`, `workspaces/coordination.ts` | Ordinary admission and exclusion across linked checkouts | [Admission](ledger/decision-ordinary-admission.md) |
| `crew/reservations.ts`, `crew/background-admission.ts` | Bind a checkout, save a receipt and retire only the matching attempt | [Admission](ledger/decision-ordinary-admission.md) |
| `commands/context.ts`, `commands/join.ts` | Deliver complete context and verify enrollment | |
| `commands/claim.ts`, `commands/claim-push.ts`, `board/joined-activity.ts` | Identify competing work and distinguish claim from branch publication | |
| `commands/crew/wait.ts`, `crew/roster.ts`, `runtime/crew-host.ts` | Shared wait lifecycle and host observations | [Progress](ledger/decision-verified-crew-progress.md) |
| `runtime/codex/ordinary-crew.ts`, `runtime/codex/native-crew.ts`, `runtime/claude/crew.ts` | Verify assignments, read worker state and perform host operations | |
| `commands/crew/tick.ts`, `commands/crew/tick-ports.ts`, `crew/close-out.ts` | Reconcile a change, check delivery and refill eligible slots | [Progress](ledger/decision-verified-crew-progress.md) |
| `crew/machine-participants.ts` | Discover handles independently of operational runs | [Admission](ledger/decision-ordinary-admission.md) |
| `crew/managed-run-capacity.ts` | Verify membership under the machine lock before saving a reservation | [Admission](ledger/decision-ordinary-admission.md) |
| `tests/crew-ordinary-git.ts` | Exercise entry, assignment, pickup and actual Git claims | [Admission](ledger/decision-ordinary-admission.md) |

## External references

- [Shared execution capacity](../codex-runtime-support/ledger/decision-execution-capacity.md)
- [Ordinary crew on Codex](../../../skills/spec/native-entry.md#ordinary-crew)
