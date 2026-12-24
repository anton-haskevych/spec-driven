---
needs: [8]
pr: E
---

# Phase 8a — The move sends nothing twice and tells the truth

**Goal:** The move of unsent changes and claims repeats nothing that already landed, and what it says is true, also when it is killed or several commands start it together.

**Outcome:** when you or Taras update, no task or phase shows up twice and no false alarm is printed. Low risk: small fixes, all in the move.

**Files to touch** (under `skills/spec/tools/`):
- `old-files/old-changes.ts`, `old-files/claims-and-changes.ts`
- `record/changes-here.ts`, `commands/crew/open-crews.ts`

## Implementation guidance

A rehearsal on copies of this Mac's real data found these faults on December 23. The report with causes, lines and steps is `.git/evidence/fast-spec-operations/move-rehearsal/release-4/REPORT.md` in the main checkout, beside its scripts. Reproduce each fault with its script before you fix it.

Faults 1 and 2 share a cause: the move compares with a board and claims the hub stored earlier, before the first refresh. Refresh first. Without an answer from the remote, say that it could not be checked and keep the old file. Never guess.

Fault 5 is in released versions, so it is not part of this phase.

Never run this branch's tools in a real project. The scripts bring their own sandbox with `HOME`, `SPEC_HUB` and a guard.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
