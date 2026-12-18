---
needs: [4b]
pr: C
---

# Phase 4e · Detect blockers and verify completion by polling

**Goal:** Catch a blocker even on the first poll and keep unfinished work visible through failure and restart.

**Outcome:** Both hosts catch actionable changes without notifications and keep incomplete, unverified or unpublished work open.

**Files to touch:** Start under `skills/spec/tools/`.

- `commands/crew/wait.ts`
- `crew/roster.ts`
- `commands/crew/tick.ts`
- `commands/crew/tick-ports.ts`
- `crew/close-out.ts`
- `close/board.ts`
- `plan/state-source.ts`
- `tests/crew-wait.test.ts`

## Implementation guidance

Start with notifications disabled. Reuse [4b](phase-4b-recover-a-worker-stopped-before-claiming.md)'s distinction between a terminal worker, recoverable startup and confirmed handoff. Compare the first sample with the last handled facts for this generation. Report new blockers once. A retained terminal hold must not trigger a tight loop. An observation error cannot advance the baseline or look like a healthy heartbeat.

Read relevant claim, run, phase and question changes, including answers and file-backed notes. Task ticks can leave the plan version unchanged. Queued changes can leave the board tip unchanged. Keep progress quiet unless action is possible. Check the complete published phase list, relevant queue entries, PR delivery and handoff evidence before finishing. Preserve unknowns and continue independent work.

Use the fake clock and both ordinary host adapters. Cover a blocker between tick and wait, a remote question while working, recovery after failed reads and restart. Repeat the [false-completion fixtures](../research/phase-4/2026-12-17-startup-and-feedback-recon.md#monitoring-and-completion) with a missing final phase and a queued final tick. Neither may finish. Include a successful published control.

Use the [Phase 4 contract](../technical.md#one-active-wait) and [approved design](phase-4-parallel-worker-startup.md). Group C keeps the existing lane and handoff rules.

## Deliverables

The board holds task `4.6` in phase `4e`. Record it through `phase tick overseer-delivery 4e 4.6` after verifying the work.
