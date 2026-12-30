---
needs: [7a]
needs-merged: [7]
pr: L
why: {"7":"It moves the same callers behind the ports","7a":"Its measurements show what a claim costs besides GitHub"}
work: code
code: true
---

# Phase 7aa — Claims are taken here first

**Goal:** Taking or giving back a phase is decided in the hub and reaches GitHub in the background.

**Outcome:** A worker on this Mac starts without waiting for GitHub. When two people take the same phase within the same moments, one of them is told and stops, so a few minutes of work can be lost.

**Files to touch:**
- `skills/spec/tools/claims/{take-claim,claim-attempts,claim-store,release}.ts`
- `skills/spec/tools/commands/{take-claim,claim}.ts`
- `skills/spec/tools/sync/{settle-attempts,send,give-back}.ts`
- `skills/spec/tools/tests/simulator/two-people.test.ts`

## Implementation guidance

This changes an earlier decision: claims were to stay live. Anton, 2026-12-29: "Couldn't we just get around with eventual consistency? The same mirroring mechanism for GitHub as we were talking about. For example, even if we are talking about a 5-10-minute delay, it's fine." He doesn't expect himself and Taras to take the same phase at the same time.

- **On one computer** the hub decides at once and for all crews. Two workers here never get the same phase.
- **Between computers** what reaches origin first counts. The other session and its overseer are told and decide, as everywhere in this spec: tell, don't block. The sender goes out right away. Minutes are the worst case, not the plan.
- **What the hub already knows still counts.** A phase that a teammate visibly holds is refused as today.
- **Cloud starts stay as they are.** The machine gets its branch, brief and plan from GitHub, so claim, branch and plan are there before it starts. Pushes, PRs and merges stay live too.
- **Older versions** share the hub and read claims there as confirmed by origin (`claims/on-this-computer.ts`). Decide how an unsent claim looks to them.

Play it in the simulator: GitHub away for an hour, a lost answer, a crash between saving and sending, two people on one phase, and giving back a phase that was never sent.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
