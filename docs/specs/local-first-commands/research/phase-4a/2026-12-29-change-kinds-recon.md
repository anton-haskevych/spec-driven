# Phase 4a recon: what the code knows about a kind of saved change

Paths are relative to `skills/spec/tools/`. Two explorers, one wave, checked by the lead. Read at 586df45cd.

## The seam

A command calls `saveRecordChange` (`plan/record-send.ts:55`) with a free string `command`. `saveChange` plans and stores it (`record/save-change.ts:40`), `withUnsent` shows it (`record/with-unsent.ts:9`), `sendGroup` sends it through `nextGroup` (`sync/send.ts:71`, `record/next-group.ts:49`), `settle` keeps or deletes what has no place (`sync/send.ts:106`).

23 kinds can be read, `changePlanners` (`plan/intents.ts:58`) has them all. 16 are still saved. `add`, `split`, `move`, `set`, `tick`, `deployed` and `park` come only from older versions.

What a kind needs is known in these places:

| Question | Where | Kinds today |
|---|---|---|
| Tried again after a version that didn't know it | SQL, `record/unsent.ts:75` | addWork, setWork, tickWork, splitWork, moveWork, cardWork, confirm-release, explicit-status |
| Kept when it has no place | `sync/send.ts:108` | tick, tickWork, note, field, deployed, explicit-status, confirm-release |
| How many operations | default of `planWrites`, `record/plan-writes.ts:21` | 50 for all |
| Which spec | `specOf` (`record/next-group.ts:124`), `aboutSpec` (`plan/send-first.ts:12`), `affectsSpec` (`close/board.ts:39`) | only the last resolves cards |
| Name for people | `phaseCommandName`, `record/change-words.ts:27` | six are renamed |

The retry list is exactly the kinds added since the table `unsent` began (5ea136431).

Other code also asks about a kind: `phaseCommandName(…) === "tick"` in `sync/tick-commit.ts:16`, `crew/publication.ts:23,75`, `plan/displaced-changes.ts:31-63`, `record/replay.ts:17`. Notes have `noteStands`, cards have `cardDependency`. Those are behavior of one kind, not a list that a new kind can be missing from.

`sync/give-back.ts:89`, `sync/publish-live.ts:17`, `plan/revision/authority.ts:33` and `droppedNews` read `args.spec` themselves too. The phase names three answers.

## Reuse

- `Record<PlanCommand, …>` in `tests/plan-intents.test.ts:5` shows the idiom: a missing key doesn't compile.
- `isCardCommand` (`cards/intents.ts:13`) already asks "is this about a card".
- `loadedBy` and the row at `tests/runtime-boundaries.test.ts:138` keep Git and hosts out of `record/unsent.ts`, also through a new import. `plan/ops/field.ts` loads Git, so the rows can't import it. `cards/intents.ts` may import the rows, then the rows may not import it.

## Testing estimate

A refactor. Existing: retry for all eight and `future` (`delayed-ticks.test.ts:302`), kept with all details (`:239`), words (`dropped-changes.test.ts:56`), specs (`close-board.test.ts:25-42`), held specs (`unsent-changes.test.ts:115-205`).

Gaps where a wrong row would stay unseen:
- nothing says that a dropped kind outside the kept list leaves no displaced row
- `affectsSpec` is never asked about `cardWork`
- the names of addWork, setWork, splitWork and moveWork

First assertion: a `cardWork` change of a card that covers the spec holds it (`close-board.test.ts`), green before and after. Command: `bun test ./skills/spec/tools/tests/close-board.test.ts`. No file comes near 250 lines except `delayed-ticks.test.ts` (313 already). Add nothing there.
