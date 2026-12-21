---
date: 2026-12-20
wave: 1
lens: implementation
slug: wait-and-admission
brief: product-brief.md
---

# How a crew gets another turn

*Immutable research for the [approved brief](../product-brief.md). Paths start at `skills/spec/tools/` unless otherwise stated.*

## Verified

The December 20 exploration used 05925f76. The latest host changes are checked separately. The [seed](../seed.md) supersedes the old fewest-workers-first policy. The [earlier capacity case](2026-12-20-wave-0-machine-capacity.md) has three crews in a different arrival order from their occupancies.

- `commands/crew/wait.ts:25–65` and `crew/wait-loop.ts:20–56` sample immediately, every 20 seconds locally and 60 seconds remotely, with a 30-minute heartbeat. A fake clock over five quiet waits counted 455 roster samples and 155 origin checks including endpoints. These are function calls inside waiting processes. They do not each invoke a model.
- `crew/wait-project.ts:45–103` stores handled facts at tick and compares them on the next wait. Lines 106–137 require a pending edit for an empty roster. `crew/wait-local.ts:24–26` derives whole-board scope solely from launched jobs. A crew can have eligible work, zero jobs and no supported capacity wait.
- `commands/crew/tick.ts:120–157` can retire and refill in the same tick. `commands/crew/tick-refill.ts:63–85,136–174,210–245` estimates room, checks candidates and starts several attempts concurrently. A committed worker result or change of phase alone is insufficient evidence of capacity. Two observed phase-completion wakes in Fast Reliable Commands produced zero close-outs and zero starts.
- `crew/managed-run-capacity.ts:16–60` serializes ordinary starts using the user machine directory and existing capacity lock. `crew/reservations.ts:20–47` distinguishes occupied capacity from retained targets. In an in-memory six-worker replay one verified stop exposed one machine opening to three separate crews while preserving the stopped slot ID. `crew/roster.ts:15–31` reported no change to a crew watching a different worker.

## Reuse

Keep the controller, run generation, board filters, ownership and close-out checks. Use one shared decision at admission for targeted and ordinary launches. The polling baseline in [Overseer Delivery 4e](../../overseer-delivery/phases/phase-4e-detect-blockers-and-verify-completion-by-polling.md) and its [deferred 4f](../../overseer-delivery/phases/phase-4f-wake-the-wait-early-on-relevant-changes.md) already separate a signal from a scheduling decision.

## Neighbors

The graph returned four open neighbors. They are related work, with no blanket prerequisite.

| Neighbor | Ownership boundary |
|---|---|
| [Fast Reliable Commands](../../fast-reliable-commands/CLAUDE.md) | Reuse the merged worker follow-up and process evidence. Recheck later validation and local-report work before editing shared instructions or reports. |
| [Fast Reliable Crews](../../fast-reliable-crews/CLAUDE.md) | Reuse admission, interrupted launch and controller checks. |
| [Overseer Delivery](../../overseer-delivery/CLAUDE.md) | Keep existing wait behavior as the fallback. Its deferred signals are evidence, not another work item to duplicate. |
| [Ship Completed Phases](../../ship-completed-phases/CLAUDE.md) | It owns release preparation, holds and continuation. The coordinator must consume the same eligibility and dispatch decisions as the controller. |

## Still open

Who can act after a model turn ends? Which launches can bypass a waiting crew? Which observations have no reliable local notification? These drove the next two waves.
