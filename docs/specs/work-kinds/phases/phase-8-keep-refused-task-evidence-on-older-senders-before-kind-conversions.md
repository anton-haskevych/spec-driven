# Phase 8 — Keep refused task evidence on older senders before kind conversions

**Goal:** A sender that cannot write a newer plan keeps the original task evidence for recovery.

**Outcome:** The author can recover a refused tick while unrelated specs continue to sync. This patch can reach senders before any work kind conversion changes the proof a task requires.

**Files to touch:**
- `skills/spec/tools/sync/send.ts`
- `skills/spec/tools/plan/displaced-changes.ts`
- `skills/spec/tools/tests/delayed-ticks.test.ts`
- `skills/spec/tools/tests/simulator/news-lines.ts`
- `skills/spec/tools/tests/simulator/news.test.ts`

## Implementation guidance

Use the two existing recovery patches from phase 1. The first keeps rejected evidence and matches a corrected tick by its stable task ID. The second verifies the notice after a competing writer closes a task. Keep this release independent of work kinds, layout changes and live marks.

Check the sender with two specs. One refuses the tick and keeps the task and question intact. The other still receives its edit. Confirm the author can find the refused evidence and gets the right notice. Follow the project gate on the release candidate.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
