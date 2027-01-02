# Phase 8 preflight: the old cost can't come back (2027-01-01)

## Findings that change the plan

1. **The list of who asks is longer than the phase says.** It names ten files with `gitMergeEvidence`; there are five. But `--is-ancestor` stands in about twenty files, and fifteen import `core/contains-commit.ts`. A rule about `gitMergeEvidence` alone is blind to `crew/branch-history.ts:19` and to any new file like it.
2. **The words can't tell "did it merge" from "did my push arrive"** (`publish/push-commit.ts:45`). So every file that asks is named, grouped by its question.
3. **Guard blindness.** `KeptEvidence` is no parameter type anywhere that matters (`plan/merge-proof.ts:24`, `plan/pr-sync.ts:131`). The settle is covered by the count in `one-settle.test.ts`, and nothing covers another writer.
4. **A call in a plan is the wrong thing to look for.** `plan/pr-sync-send.ts:36` puts the evidence into a `const` and the plan into another. `commands/crew/continue.ts:141` closes over it. What was read before the write is legal in a plan (`plan/board-upkeep.ts:58`), and only what asks later isn't.
5. **`plan/revision/save.ts:94` and the stamp** aren't in the phase's list of foreground callers.

## House rules
`lint/one-way-out.ts` is the idiom: words and names, exact counts, one JSON with reasons, an example per case in a real `bun lint`. Its own file is 116 lines and has one subject, so the new rules are files beside it. Canon that bites: SRP (two questions, two rules), one home for each fact (the list of asking helpers is written once and both rules read it). DDD skipped, nothing of the domain changes. No production code changes.

## The amended plan

1. `lint/merge-questions.ts`, rule `spec-driven/merge-questions`. A site is an import or re-export of a helper that asks (`gitMergeEvidence`, `gitAncestry`, `localHeads`, `hasShipped`, `evidenceBySpec`, `answerBook`, `contains`, `containsCommit`, `provenIn`) or the word `--is-ancestor`, `--merged` or `--contains` anywhere. The owners are free. Others stand in `lint/merge-questions.json`, grouped by the question they ask with a reason, each with its exact number. More fails with "`plan/git-answers.ts` owns this answer and keeps it in the hub …", fewer fails with "set it to n".
2. `lint/retried-plans.ts`, rule `spec-driven/retried-plans`. It starts at each plan: the second argument of `writeRecord`, the third of `writeSpecs` and `writeRelease`, and whatever is typed `RecordPlan`. It follows names to their definitions in the file. What a function body does runs in the retry: there a Git, a runner or a helper that goes out counts. What stands outside a function ran before: there only makers of something that asks later count (`gitMergeEvidence`, `gitAncestry`, `localHeads`, `gitHistory`, `remoteGit`, `networkGit`). Exact numbers with reasons for `pr-sync-send`, `continue` and `revision/save`.
3. Examples for both in `tests/merge-questions.test.ts` and `tests/retried-plans.test.ts`, in `ARCHITECTURE`.
4. `AGENTS.md`: who owns the answer, where it is kept, the two rules.
5. The measurement, once, into the ledger.

Known limits, to be stated in the rule: a plan handed over by another file under a neutral name, and `rev-list --not`.

## Defaults applied
- The stamp stays as it is: once per command, a person waits. Its comment is corrected.
- `rev-list … --not` is not a site, because most of them ask what isn't pushed.
- No new parameter types for plans: one more check of the same thing.

## Forks for you
None.
