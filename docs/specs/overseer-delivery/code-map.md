# Code map

Paths below start at `skills/spec/tools/`.

## Introduced by this spec

| File | Role | Phase |
|---|---|---|
| `crew/ordinary-capacity.ts` | Count uncovered executions and reservations, separately from historical holds | 1 |
| `crew/independent.ts` | Reserve targeted starts and connect standalone claims to release | 1 |
| `crew/ordinary-picks.ts` | Apply outstanding work before limiting lanes and recover proved receipts | 1 |
| `runtime/claude/job-inventory.ts` | Read participating job metadata from Codex without starting Claude | 1 |
| `plan/revision/view.ts` | Read assignments, waiting approvals and incoming references | 2 |
| `plan/revision/preview.ts` | Resolve edit targets and build a checked proposal from authoritative inputs | 2 |
| `plan/revision/transfer.ts` | Preserve task identities and approvals, redirect consumers and keep retirement history | 2 |
| `plan/revision/priority.ts` | Advance eligible prerequisites within a spec's existing board positions | 2 |
| `plan/revision/save.ts` | Recheck the proposal at each attempt and confirm the exact revision on origin | 2 |
| `plan/revision/publication.ts` | Publish file and board changes atomically and recover checkout updates | 2 |

## Existing files touched

| File | Why we care | Ledger |
|---|---|---|
| `crew/machine-participants.ts` | Discover handles independently of operational runs | [Admission](ledger/decision-ordinary-admission.md) |
| `crew/managed-run-capacity.ts` | Verify membership under the machine lock before saving a reservation | [Admission](ledger/decision-ordinary-admission.md) |
| `tests/crew-ordinary-git.ts` | Exercise entry, assignment, pickup and actual Git claims | [Admission](ledger/decision-ordinary-admission.md) |
| `commands/plan.ts` | Shared show, preview, checked save and creation entry | [Recovery](ledger/decision-revision-recovery.md) |
| `board/lanes.ts` | Apply the saved preference after normal ranking and before crew picks | |
| `runtime/codex/ordinary-work.ts` | Check native revision scope against the original request | [Recovery](ledger/decision-revision-recovery.md) |

## External references

- [Shared execution capacity](../codex-runtime-support/ledger/decision-execution-capacity.md)
- [Ordinary crew on Codex](../../../skills/spec/native-entry.md#ordinary-crew)
