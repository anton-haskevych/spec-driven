# Phase 1 preflight: requested results

Checked against `principles.md`, `AGENTS.md` and the code named in the [recon](2026-12-30-coverage-recon.md). Paths are relative to `skills/spec/tools/`.

## Findings that change the plan

1. **Ignoring retired phases contradicts accepting finished work.** `technical.md` says to ignore retired phases. A phase can only retire with every task done (`plan/revision/transfer.ts:68`), so that rule would discard exactly the delivered results. When a colleague finishes the labelled task before a "move the rest and retire" is sent (`tests/plan-revision-saved.test.ts:64`), the whole revision would be refused because the result was delivered. Count finished tasks wherever they are, open ones only in active phases.
2. **Only two commands can lose coverage.** `plan/ops/{split,move,set}.ts` never change words. Carrying the declared ids with every command would stop older sessions for nothing.
3. **Raising the writer floor stops every older session on the computer** (`hub/change.ts:249`). Carry ids, and ask for the floor, only when the spec declares results. For a single task edit only when it removes a declared label or has no reviewed wording.
4. **A refused `task` at send is lost** (`record/change-kinds.ts:38`). The refusal has to say that all of it is kept. Settling such a change must go by its task, as for ticks (`plan/displaced-changes.ts:34`), because the correction has other words.
5. **A guide needs three copies to be understood.** With main and the checkout alone, a missing line is either old or removed on purpose. The copy where they parted tells which.
6. **Transfers can create false coverage** (`transfer.ts:52`). It is a collision when both specs declare the moved label. After phase 4's relabelling the source doesn't declare it, so that procedure stays open.
7. **Errors in the doctor block the edit hook.** Someone who first declares D2 and then adds its task would be told to undo. A gap is a warning, an unreadable declaration an error.

## Clean Code, Clean Architecture, SOLID and DDD against coverage

- **One rule, three callers.** `plan/requested.ts` stays pure: guide text and tasks in, ids out. It knows no spec source, no Git and no message about where it runs. `planChangePlan`, `decideRevision` and `issuesIntroducedBy` own the refusal in their own form.
- **Dependency rule.** `plan/ops` and `decision.ts` may not select state (`bunfig.toml`). Ids come in as an argument. Reading guides lives in `plan/requested-guide.ts`, called by the writer, the preview and the save.
- **House idiom.** Before and after are compared and only new problems count (`changedWaits`, `newProblems`). Follow it with sets of ids.
- **Guard blindness.** `tests/revision-fixture.ts:29` has no main, so tests of revisions can't see a stale checkout. Add one case with a main.

## Amendments, the plan to build

1. `plan/requested.ts`: `readRequested(guide)` → ids with words, and problems (malformed line, repeated id). `coveredBy(phases)`, `uncovered(ids, phases)`, `lostRequests({ declared, promised }, before, after)`.
2. `plan/requested-guide.ts`: `declaredFor(git, folder)`. Declared here or on the newest known main, minus what either side removed since they parted. No main: this checkout.
3. **Creation:** `commands/plan.ts` refuses problems and uncovered ids after it recognised an earlier save and before the first save.
4. **Single board edits:** the `task` intent gets an optional `requested: string[]`. `planChangePlan` refuses a loss with `keep`. `record/next-group.ts` passes `keep` on. A draft step can't carry the field.
5. **Revisions:** `decideRevision` takes coverage per spec and refuses a loss and a colliding transfer. The preview records what the change newly covers. `save-here.ts` reads the guides again, stores `requested: [{ spec, declared, promised }]` and asks for writer 9.
6. **Files:** `issuesIntroducedBy` refuses a newly lost id. The checkout's own guide counts there, because guide and tasks are in the same files.
7. **Doctor:** full check and the scoped check of `CLAUDE.md`: problems are errors, gaps warnings. If `planWriteProblem` finds the plan unreadable, one warning says that coverage is unknown and why.
8. **Words:** `references/layout.md` gets the convention, `phases.md` and `without-code.md` the requested recommendation. The message for an unused check names design as the home of a requested analysis.
9. **First test** as in the recon. Then: finished meanwhile with a second step, old checkout, guide-only change after the preview, retry without duplicate, older saved edits, standalone comparison beside an unused check, frozen banner without a record.

## Defaults applied

- Gaps are warnings and old gaps never block an edit.
- A removed declaration counts as removed once it is edited in this checkout, committed or not.
- `[D<n>]` with a positive number. No new plan fields.

## Forks for you

None.
