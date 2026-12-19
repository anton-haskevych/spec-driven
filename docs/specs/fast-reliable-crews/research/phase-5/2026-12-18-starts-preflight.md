# Phase 5 preflight

## Findings that change the plan

1. crew/managed-run-capacity.ts:28 filters claims for comparison. Supply the complete first observation to capacityFrom and retain the narrow final comparison.
2. commands/crew/launch.ts:28 and tick.ts:86 hold control through preparation. A concurrent loop alone leaves takeover blocked. Pin owner and run before releasing control.
3. workspaces/interrupted-launch.ts:34 ties cleanup to a single token. A shared token across a batch cannot prove cancellation independently.
4. commands/claim.ts:63 and crew/independent.ts:109 can reach admission after external effects. A retry of the whole command could repeat a remote action.
5. pr/actions/ready-race.ts:31 and board/load.ts:180 contain writes inside apparent observation paths. A command-level exemption loses protection.

## Clean Code

| Rule | Verdict | Concrete consequence |
|---|---|---|
| Functions and tests | Bites | Separate ordered output from scheduling in tick-refill.ts:139. Test durable state during the pause. |
| Naming and errors | Bites | Preserve distinct admission, changed owner and dispatch outcomes at launch-session.ts:142. |

## Clean Architecture

| Rule | Verdict | Concrete consequence |
|---|---|---|
| Dependency direction | Bites | Keep host calls at runtime/claude/crew.ts:18 and out of selection. |
| I/O boundary | Bites | Exercise actual subprocess overlap at trees/acquire.ts:24. |

## SOLID

| Rule | Verdict | Concrete consequence |
|---|---|---|
| SRP and OCP | Bites | Leave the run controller responsible for takeover and reservation-transaction.ts:79 for commit. |
| LSP and ISP | Bites | Keep commands/launch.ts:74 usable independently. |
| DIP | Reuse | Inject core/run.ts:18 AsyncRunner. |

## Domain

| Rule | Verdict | Concrete consequence |
|---|---|---|
| Identity | Bites | Match the exact reservation before receipt and controller revision before send. run-state.ts:99 excludes caps and state. |
| Consistency | Bites | Keep each success independent with launch-receipt.ts:13 on current bytes. |

## Amendments

Retain real setup, caps, target and controller checks. Use an ordered admission queue with bounded independent preparations. Separate marker lifetime from observation and protect writes at the caller. Retry only pre-entry contention after releasing competing locks. Exercise real receipts, interrupted dispatch and stale ownership. The fast gate uses stubs, so add isolated Git and child-process evidence.

## Defaults applied

Preserve the standalone launch API. Keep diagnostics scoped to the failed operation.

## Forks for you

None.
