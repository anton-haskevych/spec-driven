---
---

# Phase 2 · Keep the successor’s claim and branch intact

**Goal:** Protect a successor on another machine even when the session tokens match.

**Outcome:** Closing an old session leaves the new holder’s claim, branch and edits alone. Moderate effort. A mistaken match can give away another person's claim.

**Files to touch** under `skills/spec/tools/` unless noted

- claims/claim-row.ts, claims/on-this-computer.ts, sessions/phase-folders.ts, sessions/closings.ts, sync/give-back.ts and sync/why-commits-wait.ts
- plan/record-tick.ts, plan/push-gate.ts, sync/send-work.ts and commands/take-claim.ts
- sessions/board-now.ts, sessions/listeners.ts, sessions/news-rules.ts, sync/sender-ports.ts and close/origin-seen.ts
- tests/give-back.test.ts, tests/lost-phase.test.ts, tests/send-work.test.ts, tests/news-rules.test.ts and tests/simulator/

## Implementation guidance

Reproduce [the refreshed claim collision](../research/2026-12-25-wave-2-recovery.md#a-phase-changes-machines) with a shared UUID and a different-ID control. Vary the person and machine independently. Exercise active work, pending ticks, automated branch sends, delayed close and takeover news. Check the exact surviving ref and saved copy.

Use stored folder and closing evidence before choosing the claim to remove. Retain the lease for movement after selection. Distinguish voluntary return with a local successor from active displacement. Preserve existing retake, fast finish, notifications and copies. Old events with no machine cannot establish one.

Use the production crew key in the simulator. Break the changed rule once to verify the simulator notices, then restore it.

Combine offline code tick, voluntary close, foreign takeover, refresh and delivery. Cover equal and distinct tokens with the folder released or gone. Check no old branch push or tick, preserved copy and unchanged successor ref. Retain the local continuation control. Retake the same folder under a different person and verify the next saved copy through pickup without relabeling older work.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

Refresh from A on main. Phase 3 inherits this phase's sender changes. Leave controller replacement and crew scheduling untouched.
