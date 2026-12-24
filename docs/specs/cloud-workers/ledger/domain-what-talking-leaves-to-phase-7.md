---
kind: domain
applies-to: [phase 6, 6a, 7]
created: 2026-12-24T08:57:14+00:00
---

# What is there for a crew that fills the cloud by itself, and what it still needs

**There:**

- **A tick can start a phase in the cloud.** `movesNow` (`commands/crew/cloud-moves.ts`) yields choices with `toCloud`, before anything that needs a slot. Phase 7 adds its own picks there, up to the
  number the person said. Host, claim, brief, notes and the lines about a refused start follow from `toCloud`.
- The tick asks `missingSetup` before each such start. Unsaved edits, a closed branch and a brief that refuses are found by the launch itself.
- **`isResting`** (`cloud-ports.ts`) reads the weekly limit at 100%. Phase 7 needs the same reader at 90%.
- Silence closes a worker and the phase goes on *here*. With a number for the cloud, decide whether it may go there again.

**Built in phase 7:** `cloud: false`, the picks, the 90%. Older plugins are stopped right before a claim, not when the number is saved (Anton, 2026-12-24): saving a number may disturb nobody.
See `technical.md` → *A crew fills the cloud by itself*.

**Was missing, or still is:**

- `stopPluginsWithoutCloud` runs in `crew launch --cloud` and in a move. The claim step of every cloud launch calls it too.
- One delivery per tick. Ten workers that finish together take ten ticks. They follow each other quickly, because what waits asks for another look.
- A launch that is refused before its start is tried again by every tick of the overseer and every five minutes in the background. With many phases that is one line each.

**Not tried with a real session:** a worker that is told to stop, a nudge, an answer sent twice, a move. The rules in `cloud-worker.md` say what it should do.
