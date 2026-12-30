# Phase 4a preflight: one row for each kind of saved change

Paths are relative to `skills/spec/tools/`. Input: the recon note beside this file.

## Findings that change the plan

1. **"Is it tried again" needs no field.** A change carries `UNKNOWN_COMMAND` only when the version that tried it had no planner (`record/next-group.ts:115`). A version with a row knows the kind, so it is worth another try. For the 15 kinds outside the SQL list the note can't occur, since every version with this table knows them. So the row's existence is the answer. A field could be set wrong, which is the loss this phase prevents.
2. **Typing the planner maps alone leaves a hole.** `saveRecordChange` takes any string (`plan/record-send.ts:55`). Typing its command by the rows makes saving a kind without a row a compile error. `SavedChange.command` stays a string, because a newer version may have written it.
3. **`Object.fromEntries` widens to an index signature** (`plan/intents.ts:59`), so the map wouldn't be checked for missing kinds. It needs its key type back.
4. **The limit is asked in four places** for saved changes: `record/save-change.ts:52`, `record/with-unsent.ts:13`, `record/next-group.ts:65,100`. If one keeps the default, a big change is saved and then dropped when sent. They go through one function. `old-files/landed.ts:44` reads only what 2.101 and older wrote and keeps the default.
5. **A kind this version doesn't know** has no row. Each reader keeps today's answer: 50 operations, not kept, its own name, about `args.spec`. Look up with `Object.hasOwn`, as `record/replay.ts:13` does.

## The canon against this unit

Policy as data in one place (single source, OCP: phase 6 adds `revise` by adding a row and a planner). The rows import nothing at runtime, so no cycle and nothing outside can be reached. `affectsSpec` stays in `close/board.ts`, because a card needs the board to answer. The row only says whether the change names a spec or a card.

## Amended plan

`record/change-kinds.ts`:

```ts
interface ChangeKind { name: string; about: "spec" | "card"; keptWithoutPlace: boolean; mostOps: number }
export const CHANGE_KINDS = { … 23 rows … } satisfies Record<string, ChangeKind>;
export type ChangeKindName = keyof typeof CHANGE_KINDS;
export function kindOf(command: string): ChangeKind   // the unknown one gets today's defaults
export function namedSpec(args: unknown): string | undefined
```

1. Fill the test gaps first, green on the old code: `cardWork` in `close-board.test.ts`, the four names in `dropped-changes.test.ts`, a dropped `addWork` or `set` that leaves no displaced row in `write-notice.test.ts`.
2. Add the rows and move the five answers. `isLeftToSend` passes the names as a parameter. `settle` reads `keptWithoutPlace`. `phaseCommandName` reads `name`. `isCardCommand` reads `about`. `specOf` and `aboutSpec` share `namedSpec`.
3. Type `changePlanners`, `deliveryPlanners`, `PLAN_INTENTS`, the command constants and `saveRecordChange` by `ChangeKindName`.
4. One function plans the writes of a saved change with its row's limit.

## Defaults applied

- No field for "tried again". Having a row says it.
- `phaseCommandName` keeps its name and callers.
- The other readers of `args.spec` stay as they are. Phase 5 and 6 decide about them.

## Forks for you

None.
