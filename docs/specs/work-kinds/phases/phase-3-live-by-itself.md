# Phase 3 — Finished work marks itself live

**Goal:** Merged work becomes live without anyone marking it, and a spec with nothing left closes itself.

**Outcome:** Work shows as live by itself once its release went through, waits for a deploy end on their own, and finished specs close. The main risk is saying live too early; what is released by hand is never guessed.

**Files to touch:**
- skills/spec/tools/plan/live-rules.ts (new)
- skills/spec/tools/plan/{phase-stage,delivery-history}.ts
- skills/spec/tools/sync/keep-current.ts
- skills/spec/tools/hub/ (one table for settled commits)
- skills/spec/tools/close/plan-facts.ts
- skills/spec/tools/playbook/settings.ts
- skills/spec/{update,babysit,SKILL}.md

## Implementation guidance

Write the decision as a pure function over the runs of one commit first; `technical.md` → *Live* has the table. Then the candidates, then the round. GitHub is asked only for commits that aren't settled, at the pace the PR lists already use. Only phases of open specs are looked at: no backfill of finished ones. `deployed` also counts as done while tasks are open (`phaseDocDone`), so never write it before every task is ticked. `update.md` says "never infer a deploy from a merge": replace that rule, it is what Anton changed. A failed release is shown, never marked. Before the PR, run the decision once over the 19 waiting CRM phases from the wave 2 recon with a read-only copy of its record, and look at every answer by eye.

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
