---
date: 2026-12-20
wave: 0
lens: inherited
from: 2026-12-20-overseer-coordination-and-command-timeouts
slug: machine-capacity
---

# Machine capacity and fair wake-ups

*December 20 handoff. Inspected plugin 2.97.20. Preserve this snapshot when updating the brief.*

## Verified

A named crew with two active workers wanted to start a third. Another crew held three slots and an independent assignment counted against the same ceiling. The requester asked for a warning before a worker's natural close and a pause in the other crew's refill. The other crew said it had no replacement work planned. Later it announced a worker was nearing handoff. A checked task and a forecast did not establish a free slot. Neither chat reserved anything.

The older [investigation](../investigation.md) correctly identifies the race. Some mechanisms have changed since December 10. Paths in this table start at `skills/spec/tools/`.

| Question | Current evidence |
|---|---|
| Who counts slots? | `crew/machine.ts:1–5` caps execution at six. `crew/ordinary-capacity.ts:53–90` includes participants, independent jobs and reservations. `crew/reservations.ts:22–47` checks machine room, per-run room and duplicate targets. |
| Who can grant one? | `crew/managed-run-capacity.ts:16–54` already coordinates ordinary execution through the machine index and capacity lock, excluding babysitters. `crew/reservation-transaction.ts:76–124` rechecks state under the scoped lease. The shared admission point is a starting point for fairness. |
| What wakes the controller? | `crew/wait-project.ts:63–103,106–126` watches the run, relevant edits, local state, board and claims. It accepts an empty roster only when a recorded edit is blocking. `crew/wait-local.ts:24–25,50–66` restricts the local sample to relevant specs. Neither promises the next free slot. |
| Why does the returning crew have an advantage? | `commands/crew/tick.ts:120–157` retires workers and enters refill in one call. `commands/crew/tick-refill.ts:54–66,136–174,210–245` chooses eligible successors and launches them. A different controller cannot rely on a conversation to win admission. |
| What about manual launch or retry? | `commands/crew/targeted-launch.ts:83–125` rechecks selection before dispatch. `crew/independent.ts:75–125` handles another route. Verify reservations across ordinary callers, including continuation and recovery. |
| What is explicitly instructed? | `skills/spec/oversee-crew.md:117,130–142,348` says to inspect overlaps, coordinate where necessary and wait when full. No explicit instruction tells crews to negotiate capacity. |

## Reuse

Keep the existing run, machine membership, admission, reservation and recovery. The task is to choose who can take a newly available place, wake just that controller and recheck eligibility before dispatch. A per-repository queue cannot see other repositories. An independent worker counts against the ceiling. It must never disappear from capacity merely because it lacks a named overseer.

## Concrete acceptance cases

1. Start with all six slots occupied. B, C and A are waiting in that order. When A returns one slot, only B gets a capacity wake. A cannot immediately refill ahead of B. B re-enters at the tail if still hungry.
2. Free two slots together. B and C can each take one. Repeated waits, concurrent ticks, targeted starts and a same-phase continuation cannot duplicate a turn or exceed six. Unrelated project-change wakes may still occur.
3. A crew with no workers can wait. If capacity appears between observation and registration, it does not miss its turn. A crew at its own cap or without eligible work cannot reserve a free slot.
4. Pause, transfer, close or lose the selected controller. Pass its unused opportunity on safely. An old controller cannot redeem it later. Preserve any attempt that may have reached the host. Expiry alone cannot prove shutdown.
5. Run separately and together across repositories and hosts. No manual wake-up, slot bargaining, extra user prompt or interruption of another crew. Verify actual admission and worker start counts, not just queue text.

## Still open

Validate whether the existing capacity lock and wait samples suffice for durable FIFO. Decide how to order requests that arrive together, recover a lost wake and distinguish a missed offer from an uncertain dispatch. Do not assume the old prototype's timers or per-repo marker. Scope out terminal UX and worker interruption unless separately agreed.

See [coordination guidance](../../../journals/2026-12-20-overseer-coordination-and-command-timeouts.md#communication-guidance) for the small independent change.
