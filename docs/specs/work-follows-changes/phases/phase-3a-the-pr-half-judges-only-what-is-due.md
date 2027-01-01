---
work: code
code: true
---

# Phase 3a — The PR half judges only what is due

**Goal:** `recordSeenPrs` judges only the due specs and remembers what it found.

**Outcome:** One merged PR costs one small check, however large the board is. Work that can't be proven stops coming back.

**Files to touch:**
- skills/spec/tools/sync/settle.ts
- skills/spec/tools/plan/record-seen-prs.ts
- skills/spec/tools/plan/seen-prs.ts
- skills/spec/tools/plan/merge-proof.ts

## Implementation guidance

Today one settle compares all 156 specs and asks Git about each merge before it knows which are due. Give it the due specs of phase 3, ten at a time, and write a row for each with what the recorder of phase 6 noted: unproven, unsure, or that it depended on main's tip.

The specs searched for waiters stay all of them. Only the specs that are judged get fewer. What counts as merged stays as it is. If a case needs a rule to change, stop and ask.

## Deliverables

The tasks are on the board: `phase tick work-follows-changes <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

- A merge is unproven only when every answer was known. Otherwise it is unsure and asked again at a time.
- The release half still checks everything until phase 3b. A spec may count as judged only when both halves are done, so until then the row of the whole project must keep the release half running as today.
- Until phase 4 a spec with an open release is due with each read of the PRs.
