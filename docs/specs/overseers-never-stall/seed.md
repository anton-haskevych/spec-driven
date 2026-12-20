---
from: 2026-12-20-overseer-coordination-and-command-timeouts
created: 2026-12-20T14:56:17-08:00
---

# Overseers never stall

## Why it branched

A crew asked another crew to give advance warning of a free worker slot and delay its refill. The other crew had no replacement planned. Notification, priority and exclusive admission are scheduling responsibilities. The discussion updates the existing prep on card c2. Keep the same spec.

## In the user's words

> “Oh yeah definitely. It needs to be working so that if we have another overseer running something and then he frees up his own slot (let's say his work is finished), we should let another overseer know: "Hey there is a new available slot if you want to pick it up."”

> “And let's say, if you have three overseers running, I don't want one completed slot to activate all of them and then just create chaos (all of them trying to reclaim the same thing at the same time) So it would require some kind of parallelization and orchestration, something like a FIFO queue here”

> “If overseer needs to talk to his subagents, to his workers, it's absolutely alright to keep it. However if we are talking about overseer messaging another overseer, that might create a real issue”

Anton, December 20, 2026.

## Decided

- **Current order is FIFO among eligible waiting crews across the machine.** This supersedes the December 10 proposal to prefer fewer active workers. Keep the existing six execution slots, per-crew limits and separate babysitter capacity.
- One queued turn per crew. One available slot wakes at most one eligible waiter. Two slots can wake two distinct waiters. A successful crew goes to the back if it still needs capacity. The crew returning a slot has no automatic first refusal.
- Keep the ordinary wait and tick workflow. A crew with zero jobs can wait for capacity. No bargaining by chat, new user command, additional approval or mandatory background service.
- A paused, gone, ineligible or unresponsive waiter must not strand a free slot. Only an unused offer may expire. Preserve work and existing claims when a send or shutdown is uncertain.
- Keep worker communication intact. Treat the [small cross-crew guidance correction](../../journals/2026-12-20-overseer-coordination-and-command-timeouts.md#communication-guidance) as independently useful. Pair it with functioning capacity waits before relying on silence alone.

## What the original work needs

Independent of the partial PR feature. No change to the PR hold, deployment authority or user approval rules. Both ordinary hosts must agree on who can start. Preserve the original investigation, including the rejected repository-only design.

## Evidence

- [December 20 observations and acceptance cases](research/2026-12-20-wave-0-machine-capacity.md)
- [Current handoff journal](../../journals/2026-12-20-overseer-coordination-and-command-timeouts.md)
- [December 10 investigation](investigation.md) and [earlier unconfirmed brief](product-brief.md). Reconcile the older proposal with this seed before using it.

## Open questions

No blocker to refreshing the brief. Keep terminal survival, tab appearance and automatic interruption of a stuck worker separate from the first useful FIFO change. Those earlier proposals have no new approval. Validate whether existing machine admission and wait observations can provide a fair turn without another service.
