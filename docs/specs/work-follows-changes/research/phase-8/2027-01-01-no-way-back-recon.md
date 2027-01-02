# Phase 8 recon: the old cost can't come back (2027-01-01)

Paths are relative to `skills/spec/tools/`. Two read-only explorers, one wave. The code wins over the phase text.

## Seam

**Who asks Git whether something merged.** The owners are `plan/git-answers.ts` (asks and keeps), `plan/merge-evidence.ts` and `plan/spec-evidence.ts` (the words of the rules), `core/contains-commit.ts` (one question, not kept).
- Through a helper: `gitMergeEvidence` in five files, not ten (`plan/pr-sync-send.ts:36`, `commands/crew/continue.ts:139,181`, `pr/actions/open.ts:108`, `pr/actions/next-pr.ts:35`, `crew/read-release-situation.ts:127`), `gitAncestry` in two, `localHeads` in three, `hasShipped` in three, `evidenceBySpec` in `sync/settle.ts:48`. `contains`, `containsCommit` and `provenIn` in about fifteen, among them `trees/`, `crew/`, `close/`.
- With raw words, past every owner: `--is-ancestor` in some twenty files. Five of them ask about merged work (`crew/branch-history.ts:19`, `close/gather.ts:110,176`, `trees/lane-facts.ts:14`, `plan/record-tick.ts:82`). The others ask whether our own push arrived, which side is ahead, or about the board's ref (`publish/`, `core/land-on-main.ts:59`, `record/git-history.ts:18`, `mainline/newest-main.ts:10`, `board/main-ahead.ts:32`).
- `containsCommit` exists twice (`core/contains-commit.ts:5`, `publish/save-send.ts:19`).
- `rev-list … --not` also answers it in `close/gather.ts`, `crew/branch-history.ts` and `workspaces/history.ts:51`, and mostly means "not pushed yet" elsewhere.

**What runs inside a retry.** `writeRecord` (`record/write.ts:48`) runs its plan at up to five tips. 17 places call it. No background one asks Git or the network any more. In the foreground:
- `plan/pr-sync-send.ts:32` (`gitAncestry`) and `:36` (`gitMergeEvidence`, can fetch)
- `commands/crew/continue.ts:141` and `:163` (the same evidence)
- `plan/revision/save.ts:94` (the history of the board, main, the checkout, the push gate)
- Each plan under `stampedBy` (`sessions/facts.ts:41`) gathers who writes at its first try, once. `sessions/stamp.ts:11` says it never happens in a plan.
`changes.save` runs a plan once in a hub transaction, and the sender rebuilds its plans from saved arguments. Both retry nothing at origin.

## Reuse
- `lint/one-way-out.ts` with `lint/exceptions.json`: exact counts per file with a reason, both ways. Names and words, no types. `tests/lint-boundaries.test.ts` runs the real `bun lint` on examples (212 lines), `tests/lint-config.ts` copies the rule files.
- `KeptEvidence.neverAsks`. `mergeProofPlan` takes plain `MergeEvidence`, so the type stops nobody but the settle's own port. `tests/simulator/one-settle.test.ts` counts Git over four lost races, so a settle that asks in its retry fails there.
- `typescript` isn't installed. A lint rule has scopes, no types.
- Always run by `verify`: the `ARCHITECTURE` list in `scripts/phase-tests.ts`, and `bun lint` itself.

## Testing
First test, in a new `tests/merge-questions.test.ts` beside the examples of lint (that file is near 250 lines): a new file `board/fresh.ts` that imports `gitMergeEvidence` fails `bun lint`, and the message names `plan/git-answers.ts`. Command: `bun test ./skills/spec/tools/tests/merge-questions.test.ts`. Expected today: lint exits 0. The new file needs its row in `ARCHITECTURE` and in `tests/phase-tests.test.ts`.

## For the measurement
- Installed is 2.141.0. It has phases 1 and 2. Phases 3 to 7 are on the spec branch, not released. So the numbers come from a copy of this branch's code with `source: false` handed to the ports.
- `isOffLimits` refuses a push from a source checkout, so the real runner stays safe beside a board port that pushes nothing.
