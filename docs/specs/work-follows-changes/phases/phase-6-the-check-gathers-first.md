---
work: code
code: true
---

# Phase 6 — The check keeps its answers for a retry

**Goal:** A settle judges once, keeps every answer, and a retry of its write asks neither Git nor the network.

**Outcome:** When several people or agents write to the board at once, the background check no longer starts over and falls behind.

**Files to touch:**
- skills/spec/tools/plan/recorded-evidence.ts (new)
- skills/spec/tools/sync/settle.ts
- skills/spec/tools/plan/record-seen-prs.ts
- skills/spec/tools/plan/merge-proof.ts
- skills/spec/tools/plan/delivery-history.ts
- skills/spec/tools/plan/git-ancestry.ts
- skills/spec/tools/sync/live-policy.ts
- skills/spec/tools/sync/publish-live.ts
- skills/spec/tools/sync/look-main.ts (`--finish` uses the same check of main)

## Implementation guidance

It comes before phase 3, because what is remembered there is what is noted here. `landOnRef` plans again at each of five tries. Plans that ask Git take longer than the time between two writes on a busy board, and then nobody finishes. That was seen on 2026-12-31: jobs ran for half an hour, and one finished soon after the others were stopped. It fits, and nobody proved it. [Judge, write, remember](../technical.md#judge-write-remember) has the order.

Don't write a list of what to ask beforehand. It would be a second copy of the rules of proof. Judge once with a recorder in between, and give the retry only what it kept. Change what the plans receive, not the retry: all writes to the board use it.

The rules can't say "unknown" today: a failed Git call reads as "no" in three places that technical names. That was harmless while everything was asked again. Once it is remembered, a slow moment of the Mac would become "can't be proven".

## Deliverables

The tasks are on the board: `phase tick work-follows-changes <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

- The plan of a background write takes only kept answers, by its type. Phase 8 builds on that. Foreground callers such as `plan/pr-sync-send.ts` keep evidence that asks.
- `racerBeforeNextPush` fires once. Several races need it to arm itself again.
- Reading documents one by one is one Git process each. `snapshot` takes two for all of them.
- The memo in `gitMergeEvidence` also serves `crew continue`, `pr open` and others. Extend it before building a second one beside it.
- How a retry sees that main changed is in [technical](../technical.md#other-writes-that-ask-inside-the-retry).
