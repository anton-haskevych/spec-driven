---
work: code
code: true
---

# Phase 3 — The check asks Git only what is new

**Goal:** Both halves of a settle use the kept answers, and a settle with nothing new asks Git nothing.

**Outcome:** One merged PR costs one small check, however large the board is. Work that can't be proven stops coming back. A release that failed and a write that is always refused still do, every five minutes, until phases 4 and 7.

**Files to touch:**
- skills/spec/tools/sync/settle.ts
- skills/spec/tools/sync/settle-ports.ts
- skills/spec/tools/sync/settle-live.ts
- skills/spec/tools/sync/live-policy.ts
- skills/spec/tools/sync/release-observe.ts
- skills/spec/tools/sync/older-merges.ts
- skills/spec/tools/plan/record-seen-prs.ts
- skills/spec/tools/sync/judged-projects.ts
- skills/spec/tools/sync/settle-ending.ts
- skills/spec/tools/plan/seen-prs.ts
- skills/spec/tools/plan/git-answers.ts
- skills/spec/tools/tests/simulator/ (new file)

## Implementation guidance

**Phase 6 did part of this already**, because "every question the settle asks" can't be split. Both halves share one set of answers (`plan/spec-evidence.ts`). A settle with nothing new asks Git only about commits that are missing and doesn't go to the board (`one-settle.test.ts`). `SettleEnding.unsure` names the specs that stayed open. Left here: the five minutes, a cause for each thing the full check repairs, specs that are skipped while somebody works on them ([gotcha](../ledger/gotcha-a-spec-skipped-while-claimed-can-look-unchanged.md)), and `recordOlderMerges`.

Most of the 141 processes of a quiet settle are the release half: it asks for the changed paths of every merge, and first whether it is on main. Both answers never change. The PR half needs 16 answers for the whole CRM board. Let both take their evidence from phase 6, one set for the two of them.

The whole board is still judged each time. So nothing can be left out by a wrong choice of specs, and that is why facts were chosen over conclusions ([decision](../ledger/decision-what-the-check-remembers.md)). What could still go wrong is that no check starts. Go through [what the full check repairs](../technical.md#what-the-full-check-repairs-today) with a case for each.

With "unknown" coming through now, the 5 minutes of phase 2 can go: a settle knows whether something stayed open. What counts as merged or released stays as it is. If a case needs a rule to change, stop and ask.

## Deliverables

The tasks are on the board: `phase tick work-follows-changes <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

- `recordOlderMerges` seems to be covered by `owedMerges`. Prove it with its own test (`settle-live.test.ts:130`) before removing it.
- `addsNoCode` reads main only when the commit has the PR's head. Otherwise its answer doesn't depend on main, and a move of main must not ask again.
- For the comparison with a settle that asks everything, run the same job with an empty store.
