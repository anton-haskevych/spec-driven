---
work: code
code: true
---

# Phase 1 — A branch that has the merge is open for work

**Goal:** Claiming, sending, closing and cloud workers stop calling a branch merged once it contains that merge.

**Outcome:** An agent whose branch already has the newest main can work there and its commits go out. No cost. Small risk: none of the four may be forgotten, or commits wait without a reason.

**Files to touch** (under `skills/spec/tools/`):
- `publish/branch-rules.ts`, `pr/seen-pulls.ts`
- `commands/claim-branch.ts`, `sync/{why-commits-wait,send-work}.ts`, `close/origin-seen.ts`, `commands/crew/in-its-name.ts`
- `crew/read-landed-work.ts` and `plan/merge-proof.ts`: `contains` goes to `core/`
- `commands/crew/cloud-objection.ts` keeps today's answer for now. It has no commit to ask about, and phase 2 changes it
- `crew/{land-cloud,deliver-lane}.ts`, where `closed` gets the commit that would be sent
- `tests/saved-edits-rules.test.ts`, `tests/origin-seen.test.ts`, `tests/claim-command.git.test.ts`, `tests/after-round.ts`
- `tests/simulator/{folders,cloud-ports}.ts`, for their inputs only

## Implementation guidance

Sessions are told "Don't commit here" on a branch that already starts at today's main, because four readers ask only whether a PR with this name ever merged. Give them one shared answer: the merged PR whose merge this branch lacks. [Technical §1 and §2](../technical.md#1-the-merge-a-branch-may-lack) have the rule and who has Git at hand. Phase 2 uses the same function to decide about a restart.

Start with the pure function and a table: open beside merged, closed after merged, a fork, another base, none. Change the rule of `pullOf` itself and give it "contains" as a function, because that file may not touch Git. Then `whyCommitsStay` and every message get the right PR without a second fact beside it. Keep today's answer when the merge commit is unknown or not in the clone. `claim-command.git.test.ts:80` already shows the warning. Extend it with the same branch once it has the merge: no warning, and its commit arrives on origin. Its hub row has no stored answer today, so give `roundFor` an optional `gh` answer.

The warning still says "place the phase again". That becomes true with phase 2, in the same PR.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

- `saved-edits-rules.test.ts:51` pins that a newer closed PR wins in `pullOf`. That changes on purpose: all four callers want the new rule, and with two functions a message could name another PR than the decision.
- Real Git test of this phase: `claim-command.git.test.ts`.
