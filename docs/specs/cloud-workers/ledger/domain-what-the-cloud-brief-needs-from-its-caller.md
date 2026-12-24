---
kind: domain
applies-to: [phase 4, 5]
created: 2026-12-23T23:39:49-08:00
---

# What the cloud brief needs from the launch, and what it promises the worker

**The launch** calls `cloudBrief(tree, { state, phase, assignment })` (`crew/cloud-brief.ts`):

- `tree` is the phase's folder, brought up to date. Settings, gates, ledger and lessons are read there.
- `state` has to come from the board (`readPlansAt` → `joinedSpecState`), or the call refuses. Its `inFlight` holds the answers former workers got.
- `sharedBranch` is `laneSpecBranch(…)`, else the default branch. `phaseBranch` is the one the work lands on.
- It refuses with a `Result`. Call it before the row is saved. Take its line out of `knip.jsonc`.

**The worker was promised:**

- its branch is on origin before it starts
- every message begins with `Message <n>`, numbers go up by one, and a message that wasn't confirmed comes again with the same number
- a message that gives an approval quotes the person
- an open question is never taken for silence, and nobody waits for a push for less than 45 minutes

`cameBackText` (`crew/message-text.ts`) begins with other words. Whoever sends puts the number in front.
