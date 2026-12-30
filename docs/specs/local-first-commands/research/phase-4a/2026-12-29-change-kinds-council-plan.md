# Phase 4a: persona council on the plan (2026-12-29)

Scope: one plain table for facts about a kind, read by the hub store, the sender and the starts. The risk is a change lost without a word, and versions that share the table. Council: an architect in the manner of Robert C. Martin and Linus Torvalds (whole use case, layers, clean architecture), a SpaceX flight-software engineer (mixed versions, silent loss, tests), a TypeScript maintainer in the manner of Matt Pocock and Kent C. Dodds (types, smells, maintainability).
Inputs: the recon and preflight notes beside this file. Opinions only.

## Verdicts

| Question | Architect | Flight software | Maintainer |
|---|---|---|---|
| The design | build it, four corrections | fits, four corrections | fits, three changes |
| A row replaces the retry list | yes, when every row must have a planner | yes, checked in every commit since 2.102.0 | yes |
| `mostOps` | optional | not raised | optional |
| Which specs | singular now | can't express several | plural now |

## Adopted

| What changes in the plan and where | Why |
|---|---|
| `kindOf` answers undefined for an unknown kind. Only the kept answer has a default, and it is "kept" | A made-up row is dead code (architect). If an unknown kind is ever dropped, its work must stay (flight software) |
| `mostOps` is optional and falls back to `MAX_OPS`. The shared function takes the change, not a limit | 23 copies of 50 say nothing. A forgotten limit refuses when saving, so it is seen (architect, maintainer) |
| `keptWithoutPlace` becomes `keptWhenDropped`, required | A commit that is gone is dropped too, `record/next-group.ts:82` (maintainer) |
| `name` stays, with a comment that it also decides which changes are the same command | `plan/displaced-changes.ts:31`, `sync/tick-commit.ts:16` (all three) |
| `cardWork` keeps the name `cardWork`, and the words test says so | "card" looks right and would change the news and the matching (architect) |
| Both complete planner maps must cover exactly the rows. The `ChangePlanners` annotation goes, the command constants use `satisfies` | A row without a planner is retried forever. An annotated constant widens the key and hides it (flight software and maintainer, both probed) |
| `saveChangeOf` and `commandForCard` are typed too | `plan/record-push.ts:20` calls `saveChangeOf` directly (all three) |
| `affectsSpec` stays in `close/board.ts` with its strict check and becomes a `switch` on `about` without a default | Phase 6 adds a value there and it stops compiling (maintainer). Padded names must stay "can't identify" (architect, flight software) |
| `sync/publish-live.ts:18` and `sync/give-back.ts:89` read the spec through `namedSpec` | Same answer today, one place for phase 6 to extend (architect) |
| The old and new answers for all 23 kinds are compared once, not committed | A wrong kept value on an untested kind survives the tests (maintainer) |
| A ledger entry for phase 6: 51 operations saved, shown, held and sent, and what `about` can't say yet | The limit can't be tested while every kind has 50 (all three) |

## Not adopted, and why

- **Rename `name` to `verb`** (architect): `cardWork` and `explicit-status` are no verbs. The comment carries the warning.
- **`namedSpecs` as a list now** (maintainer): no kind names several specs yet, and what a held spec means for `also` belongs to phase 6. The switch and the ledger entry bring it up there.
- **Change the phase's outcome sentence** (flight software): the ledger entry says what `revise` still needs.
- **`plan/revision/authority.ts:33`** stays: it also reads `about` (architect).
