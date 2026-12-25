# Work Kinds — Technical

Paths under `skills/spec/tools/`. Ground truth: `research/2026-12-25-wave-1-*`, `wave-2-*`, `craft-*`.

## The kind of a phase

`core/work-kind.ts`, shaped like `core/gate.ts`:

```ts
export const WORK_KINDS = ["design", "code", "setup", "check", "ask"] as const;
export type WorkKind = (typeof WORK_KINDS)[number];
export function isWorkKind(value: unknown): value is WorkKind;
export const isCode = (kind: WorkKind): boolean => kind === "code";
```

| Where | Field |
|---|---|
| Phase file frontmatter | `work: setup` |
| Record phase document | `work?: WorkKind`, and `code: boolean` always written as `work === "code"` |
| `PhaseState` | `work?: WorkKind`; absent with `code: false` = "no code", kind not said |

- **Reading is lenient:** an unknown `work` is ignored and `code` decides. Don't read it with `oneOf(…, problems)` as `gate` is: one problem makes the whole phase unreadable and `readJoinedPlan` drops it silently.
- **Writing is strict:** `plan apply`, `phase add` and `plan revise`'s `addPhase` refuse a phase without `work`. The old `--code false` answers with the new wording.
- `phase set --work <kind>` and `setPhase` change it. To `code` or from `code` is refused once the phase has merges or tasks ticked by a commit.
- No layout bump. Older versions ignore `work` and keep it on their patch updates. A phase they create has none and shows as before.
- The field passes through: `plan/state-source.ts`, `plan/join.ts`, `plan/record-plan.ts`, `phases/split.ts`, `plan/ops/split.ts`, `phases/set.ts`, `plan/ops/set.ts`, `plan/ops/add.ts`, `plan/revision/history.ts`, `plan/plan-intents.ts`, `phases/template.ts`, `plan/export.ts`. Both splits lose `gate` today: fix that with it.
- A saved, unsent change with a key an older sender doesn't know is dropped by it. Send `work` changes under a new command name, which an older sender leaves for a newer one.

## The reason for a wait

`why`: a map from a `needs` / `needs-merged` / `needs-deployed` reference to one line. Frontmatter `why: { "9": "header row of the export" }`, record `why?: Record<string, string>`, command `--why "9=header row of the export"`. Required only when a code or design phase waits for a `setup`, `check` or `ask` phase, in a new or changed edge. Existing edges stay valid; the doctor warns. `goal-paths` can use the same field for every edge.

## The kind of a card

Reserved tags `Work: design`, `Work: code`, `Work: setup`. `cards/work-tag.ts` reads and writes them. `card add|update --work <kind>`; at most one per card. `check` and `ask` are refused with a pointer to idea.md's *What is a card*.
- A card without one takes the kinds of its open covering phases; else it says none.
- `card list` and the page show the kind apart and never group by these tags.
- Backlog files get `work:`; `cards/backlog-card.ts` carries it over.

## Live

`deployed` stays the stored fact (a day), so older versions and `needs-deployed` understand it. New is who writes it.

1. **Candidates** (rule in `plan/live-rules.ts`, pure): phases of open specs, code, all tasks done and pushed, `phaseShipped`, no `deployed`. The commit is each `merges[].mergedSha`, else the PR document's `mergedSha`. Without a commit: no candidate.
2. **Facts:** `gh.commitRuns(sha)` (exists, `pr/gh.ts`), and `branchRuns` on the default branch for a run that failed or was cancelled. Kept in the hub per commit once settled, so each commit is asked about until then and never again.
3. **Decision** per commit, pure:
   - paths under the project's hand-released list → `by-hand`
   - a run still going → `releasing`
   - every run succeeded, or a later success of the same workflow contains the commit → `live`
   - a run failed with no such success → `failed`, with its name
   - no runs and merged over 10 minutes ago → `live`
4. **Write:** through `record/changes-here.ts` under a hub lease, like every board change. Runs in the sync round (`sync/keep-current.ts`) at the PR lists' pace of two minutes, at most 10 commits a round, newest first.
5. **Spec status:** the same step writes `done` when `statusDue` says so. `statusDue`, `isFinished`, whole-spec `needs`, `completionProblem` and card attention all ask `holdsSpecOpen(phase, phases)` in `core/`: design, code, setup and unsorted no-code hold; `ask` never; `check` only while an open phase waits for it.

**Settings:** `deploy.paths` exists for infra the babysitter releases and requires `gate`. Allow it without `gate`: "released by hand". `deploy.gate` keeps its meaning.

**Off limits:** a tool run from a source checkout writes nothing in a project with a network remote (`core/off-limits.ts`). `writeGuard` and `onlyLooks` are unchanged: reading commands start the round, the sender writes.

**Stage:** `plan/phase-stage.ts` gives `todo | doing | built | merged | live | done` and is the only place that says finished or live. `board/card-rows.ts` `FINISHED` and `page/phases.ts` `LIVE` go. `--json` consumers: raise `BOARD_VERSION` and `PAGE_VERSION`.

**A check ticked after the merge:** `uncoveredTasks` (`plan/delivery-history.ts`) keeps `needs-merged` waiting for it. A task closed with evidence instead of a commit, after the phase's merge, has nothing to merge.

## Picking
- `readySet` sorts: begun, then design and code, then the rest. `linearReasons` skips open `setup`, `check` and `ask` phases.
- `selectExecutePhase` with no hint takes design or code only. `/spec execute <spec> <phase>` runs any kind.
- Crews: unchanged for what they launch (code). A crew's spec is complete when nothing that holds it is code; what is left is named in its report.
- Board: new lane `noCode` in `Board`; the ready lane holds design and code.

## Tests
Extend the files listed in the craft recon. New: a pure test of the live decision table; one that an unknown `work` leaves the phase readable; one that `work` survives an older writer's patch; and no-code phases in the crew simulator. No real Git test is needed.
