---
from: 2026-12-20-overseer-coordination-and-command-timeouts
created: 2026-12-20T14:56:17-08:00
---

# Fast, reliable commands

## Why it branched

An authorized document publication stopped before reaching Git because the plugin timed out discovering the local Codex daemon. A separate worker resume timed out after a turn request. Both interrupted work, with very different implications for safe recovery.

## In the user's words

> “The timeouts are so fucking annoying. Every single time the agent fucks up and then pauses and asks me for the retry, it's really really annoying.”

> “I want to understand why the timeout happens in the first place and how we can just optimize it not to have any timeouts”

> “Also where do the timeouts come from? What is the source? What is the time span? What is the blocking component? What is the waterfall of those requests? Also which components could be optimized, or sped up, or replaced? Be ambitious”

> “This speed optimization and timeouts is really critical.”

Anton, December 20, 2026.

## Decided

- Prioritize removing causes of avoidable delay. A larger timeout or blanket retry cannot be the solution. Preserve fresh authorization, current ownership and release policy.
- Keep the original request moving through recoverable technical failures. A transient failure alone does not create a new user decision. Distinguish a failure before dispatch from uncertainty after an operation could have happened.
- Capacity fairness belongs to `overseers-never-stall`. The separate [journal](../../journals/2026-12-20-overseer-coordination-and-command-timeouts.md) carries smaller instruction fixes, including unnecessary cross-crew messages.
- Proposed delivery order, subject to the brief and design discussion. Measure real workflows and eliminate the costly discovery call first. Reduce repeated startup and validation. Compare a warm process with simpler batching only if warranted. Exercise recovery under load throughout.
- No commitment to a persistent service, cross-command ownership cache or private operating system interface. No plugin changes, service restart or live worker intervention authorized by the seed.

## What the original work needs

The publication incident from `ship-completed-phases` is a regression case. Its release design does not depend on this project. Do not use a pending live publication or worker message as a benchmark.

## Evidence

- [Measured waterfall, source paths, prototypes and replication](research/2026-12-20-wave-0-command-waterfall.md)
- [Incident handoff and proposed fixes](../../journals/2026-12-20-overseer-coordination-and-command-timeouts.md)
- [Existing performance work](../fast-reliable-crews/phases/phase-6-faster-reads.md) and [scoped worker reads](../overseer-delivery/phases/phase-4d-scope-claim-reads-to-the-assigned-work.md)

## Open questions

No blocker to writing a brief. The slow subprocess has been isolated, its internal stall has not. Measure cold and loaded behavior, validate the first safe simplification and check failure rates end to end before choosing architecture. Treat the separate thread teardown race as a hypothesis until independently reproduced.
