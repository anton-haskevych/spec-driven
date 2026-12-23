---
kind: decision
applies-to: [phase 5]
created: 2026-12-22T16:24:35-08:00
---

# overseer-continuity waits for this whole spec

**Status: decided December 22.** Asked in the overseer-continuity review when its automatic switch should be built, Anton said "fully after 'fast-spec-operations'". That session passed the answer on. It reads it as the whole of that spec waiting for the whole of this one, and will declare `needs: [fast-spec-operations]` itself.

So phase 5 settles the run's columns alone. overseer-continuity builds on what ships.
