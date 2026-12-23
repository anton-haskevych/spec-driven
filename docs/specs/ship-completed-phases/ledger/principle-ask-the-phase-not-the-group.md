---
kind: principle
applies-to: [phase 3+, load-bearing]
created: 2026-12-22T20:09:24-08:00
---

# Ask the phase whether it shipped, never its group's PR document

A group's document starts over with every release, and a merged one says nothing about work finished later. `plan/delivery-history.ts` has the answers: `uncoveredTasks`, `phaseShipped`, `phasesToShip`, `phaseMerged`. Checks and approvals owe no merge.

- **Prove before replacing.** A document that is reset or gets a newer number takes the old merge with it. `crew continue` and `pr open` prove first, a board read writes the proof before the sighting.
- **Without proof the document still decides,** so older merges keep their answer. A phase that can't be proven moves to the archive's group `pr<N>` when its lane goes on.
- **"Did it land?" can say yes where the stage says built:** a merged document stays one of its reasons.
- A PR opened without `pr open` has no saved membership. Work finished after its merge then reads as merged until its lane goes on.
