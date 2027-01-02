---
work: code
code: true
---

# Phase 6 — Git's answers are kept

**Goal:** An answer of Git that can't change is asked once per computer, and a retry of a settle's write asks nobody.

**Outcome:** When several people or agents write to the board at once, the background check no longer starts over and falls behind.

**Files to touch:**
- skills/spec/tools/plan/git-answer-rules.ts (new)
- skills/spec/tools/plan/git-answer-store.ts (new)
- skills/spec/tools/plan/git-answers.ts (new)
- skills/spec/tools/hub/schema.ts
- skills/spec/tools/plan/merge-proof.ts
- skills/spec/tools/plan/delivery-history.ts
- skills/spec/tools/plan/git-ancestry.ts
- skills/spec/tools/sync/settle.ts
- skills/spec/tools/plan/record-seen-prs.ts
- skills/spec/tools/sync/live-policy.ts
- skills/spec/tools/sync/publish-live.ts
- skills/spec/tools/sync/look-main.ts (`--finish` uses the same check of main)
- skills/spec/tools/tests/runtime-boundaries.test.ts
- AGENTS.md (state table)

## Implementation guidance

This is the change the spec is about, and it comes before phase 3, which uses it. `gitMergeEvidence` already remembers what can't change, for one process. Give that memory a place in the hub. [Git's answers](../technical.md#gits-answers) has the table and says for each question what may be kept. Get that list right: a wrong "no" that is kept has no expiry.

Two types read it. The asking one goes to Git when nothing is kept. The other never asks, and what isn't there is "unknown". The writes of the settle take only the second, so Git can't come back into the retry. `landOnRef` plans again at each of five tries, and plans that ask Git take longer than the time between two writes on a busy board. Then nobody finishes. That was seen on 2026-12-31: jobs ran for half an hour, and one finished soon after the others were stopped. It fits, and nobody proved it.

Change what the plans receive, not the retry: all writes to the board use it. Foreground writes such as `plan/pr-sync-send.ts` go on asking.

## Deliverables

The tasks are on the board: `phase tick work-follows-changes <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

- The rules can't say "unknown" today. Technical names the three places. Fix them here, before anything is kept.
- How a retry sees that main changed is in [technical](../technical.md#other-writes-that-ask-inside-the-retry).
- Tell a missing commit from a Git that failed with `hasCommit`. Both give no answer, and only the second is a failure.
- `racerBeforeNextPush` fires once. Several races need it to arm itself again.
- Reading documents one by one is one Git process each. `snapshot` takes two for all of them.
- Break one rule of what may be kept on purpose once, and see the random test notice.
