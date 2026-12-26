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
- skills/spec/tools/pr/{gh,gh-records}.ts, skills/spec/tools/graph/nodes.ts
- skills/spec/tools/plan/{state-source,ops/phase-state,merge-proof,record-seen-prs,pr-observed}.ts
- skills/spec/tools/sync/settle-live.ts and skills/spec/tools/plan/ops/live.ts (new)
- skills/spec/tools/commands/{finish,phase/deployed}.ts, plan/docs/delivery-doc.ts and record/layout.ts

## Implementation guidance

B can ship before A. Use the existing code flag and leave kind exemptions and display changes to C. Exercise the writable refresh and guarded PR record write with fake ports. Keep network operations outside pure decisions. Follow a last merge through pending, failure, recovery and automatic closure with a waiting dependent. Cover a competing merge before publication, duplicate observers, an eleventh commit behind ten failures, and unknown versus confirmed empty GitHub results. See pr-opening.md for CRM rollout.

Extend the merge-proof fixture with no saved delivery and only a deploy waiter. Check a failed first merge followed by a passing gate on a second PR. Race inferred finish with a new phase and an older sender. Simulate an offline record write then recover on refresh without showing a local live mark. Inject incomplete facts and ensure none can grant credit. Preserve explicit confirmations and per-merge gate evidence.

Write the decision as a pure function over the runs of one commit first. See technical.md under Live. Then the candidates, then the round. GitHub is asked only for commits that aren't settled, at the pace the PR lists already use. Only phases of open specs are looked at: no backfill of finished ones. `deployed` also counts as done while tasks are open (`phaseDocDone`), so never write it before every task is ticked. `update.md` says "never infer a deploy from a merge": replace that rule, it is what Anton changed. A failed release is shown, never marked.

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
