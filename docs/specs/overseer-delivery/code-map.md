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
| `crew/machine-participants.ts` | Discover handles independently of operational runs | [Admission](ledger/decision-ordinary-admission.md) |
| `crew/managed-run-capacity.ts` | Verify membership under the machine lock before saving a reservation | [Admission](ledger/decision-ordinary-admission.md) |
| `tests/crew-ordinary-git.ts` | Exercise entry, assignment, pickup and actual Git claims | [Admission](ledger/decision-ordinary-admission.md) |

## External references

- [Shared execution capacity](../codex-runtime-support/ledger/decision-execution-capacity.md)
- [Ordinary crew on Codex](../../../skills/spec/native-entry.md#ordinary-crew)
