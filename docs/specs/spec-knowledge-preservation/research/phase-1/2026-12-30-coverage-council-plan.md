# Phase 1: persona council on the plan (2026-12-30)

Scope: a pure domain rule, its place in a delayed queue shared by plugin versions, and what agents do after a refusal.
Council: Linus Torvalds (the whole use case, clean architecture), Martin Kleppmann (concurrent edits and replay, long-term maintainability), Kent Beck (tests, smells, clean code), a DX engineer for the agents (refusals and recovery, proper layers).
Inputs: the [recon](2026-12-30-coverage-recon.md) and [preflight](2026-12-30-coverage-preflight.md) notes. All four reported. They read code and ran nothing.

## Verdicts

| Question | Torvalds | Kleppmann | Beck | DX |
|---|---|---|---|---|
| Pure rule at save and send | keep | keep | keep | keep |
| Compatibility | new change kinds | writer floor, conditional | new change kinds | writer floor, rarer |
| Three copies of the guide | keep | keep, with two corrections | cut, use the union | keep |
| Promised ids | keep, verify them | keep, derive them | cut | keep |
| Finished work in a retired phase counts | yes | yes | yes | yes |
| Colliding transfer | keep | not raised | cut | not raised |

## Adopted

| What changes in the plan and where | Why |
|---|---|
| Two change kinds, `taskCovered` and `reviseCovered`, both kept when dropped and going first. No writer 9, no `keep` in `next-group.ts`. | Torvalds, Beck. `addPlaced` works this way (`record/change-kinds.ts:28`). Older versions leave an unknown kind waiting (`next-group.ts:129`) and store what follows behind it. A floor would stop every older session on the computer. That also settles the DX finding on the floor. |
| The refusal wraps the task operation. `planChangePlan` stays as it is. | Torvalds. Only that operation can lose words. Its intent reader is separate, so a draft of a revision can't carry the ids. |
| Promised ids come from the labels gained in the preview's `affected` rows, at save. | Kleppmann. Those rows are verified and hashed (`plan/revision/authority.ts:15`). Solves Torvalds' finding without a new preview field. |
| A guide with an unreadable declaration removes nothing. On an edit what parses is protected, and problems block only creation. | Kleppmann, Beck. A typing error would otherwise read as a withdrawal. |
| A removal that main hasn't got since the branches parted is refused, and the message says to publish the guide first. | Kleppmann. It looks the same as an old checkout. |
| Settling a refused task edit goes by its task for edits and drops only. Adds keep the full comparison. An edit to the words it already has settles it too. | Kleppmann, DX. Two adds would both match an absent id. And without the second part the advice to correct it would never end when the right answer is to keep the task. |
| The operation carries the words of each request. A refusal names the label and its words, then the two ways on: label another delivering task first, or on the user's word record the cut and update the guide. | DX. An old checkout doesn't have the words. |
| Every task counts except approvals. The doctor reads the board plan itself, because the state leaves retired phases out. | Beck, `plan/state-source.ts:67`. |
| `references/tools/checks.md`: resolve coverage warnings before the first commit of a new spec. | DX. File-only creation has no other stop. |
| Tests: the first test also tries the second drop here. The skipped replacement is written beside it. The guide copies get one table. | Beck, Torvalds, Kleppmann. |

## Not adopted, and why

- **Drop the promised ids** (Beck) — `technical.md` and the ledger decision require them. A wait that lands without its result is the case they name.
- **Union of two guides instead of three copies** (Beck) — an old checkout would then refuse a drop that main already agreed to, and a cut would need a publication between two edits.
- **Cut the collision check** (Beck) — `phase-4-revisions.md` builds on it. Two lines of comparison prevent coverage that only looks real.
- **Report two new requests with the same id and different words** (Torvalds) — both sides add the line at the same place, so Git reports the conflict when the guides meet. Rewording is legitimate.
- **Say when an older sender ignores the rule** (Torvalds) — true and recorded as a limit: an older session's own plain drop stays unchecked until it updates.
- **A label declared after an edit was queued** (Kleppmann) — recorded as a limit. The doctor shows it.
