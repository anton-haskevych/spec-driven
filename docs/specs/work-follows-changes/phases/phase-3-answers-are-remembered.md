---
work: code
code: true
---

# Phase 3 — Each spec's answer is remembered

**Goal:** A settle judges only the specs whose stamp differs or whose answer ran out, and remembers the answer.

**Outcome:** One merged PR costs one small check, however large the board is. Work that can't be proven stops coming back.

**Files to touch:**
- skills/spec/tools/sync/ (new store and new rules)
- skills/spec/tools/hub/schema.ts
- skills/spec/tools/plan/record-seen-prs.ts
- skills/spec/tools/plan/seen-prs.ts
- skills/spec/tools/plan/merge-proof.ts
- skills/spec/tools/sync/settle-live.ts
- skills/spec/tools/sync/older-merges.ts
- skills/spec/tools/sync/release-observe.ts
- skills/spec/tools/sync/live-policy.ts
- skills/spec/tools/plan/ops/live.ts

## Implementation guidance

This is the change the spec is about. Today one settle compares all 156 specs and asks Git twice for each of 56 merges before it knows which are due. In the hub, what is known about a spec is enough to say whether its answer can have changed. Build the stamp from exactly the parts in [what is in a stamp](../technical.md#what-is-in-a-stamp), the store from [the table](../technical.md#the-table), and give both halves of the settle only the specs that are due.

The danger is an answer that is never asked for again. The full check repairs nine kinds of leftovers today ([wave 1, under Reported](../research/2026-12-31-wave-1-where-the-work-repeats.md)). Go through them one by one. What counts as merged or released stays as it is. If one of them needs a rule to change, stop and ask.

The specs searched for waiters stay all of them. Only the specs that are judged get fewer.

## Deliverables

The tasks are on the board: `phase tick work-follows-changes <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

- Save the stamp that was judged, never one taken afterwards.
- Rules files may not load `mergeWaits`, `awaitsRelease` or `releaseCandidates` where they are now. Move them or pass in their results.
- `recordOlderMerges` seems to be covered by `owedMerges`. Prove it with its own test (`settle-live.test.ts:130`) before removing it.
- One refused PR document refuses the whole batch today. With one batch per spec that ends.
- Until phase 4 a spec with an open release is due with each read of the PRs.
