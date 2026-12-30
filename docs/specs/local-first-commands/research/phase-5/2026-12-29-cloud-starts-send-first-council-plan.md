# Phase 5: persona council on the plan (2026-12-29)

Scope: a new sending step before starts, what later checks ask, and merging main into cloud lanes. The risk is in races between processes and in what a worker is told. Council: Martin Fowler (the whole use case and its owners), Kyle Kingsbury (races, crashes, versions, and layers), Junio Hamano (merges, first parents, pins, and smells), Kent Beck (simplicity, names, tests, and the agents who read the result).
Inputs: the recon and preflight notes beside this file. All four reported. Nobody ran the suite. Paths are relative to `skills/spec/tools/`.

## Verdicts

| Question | Fowler | Kingsbury | Hamano | Beck |
|---|---|---|---|---|
| Whole design | fits, three corrections | fits, three corrections | fits, three corrections | right shape, too much memory |
| The stored number | drop | keep | not asked | drop |
| Main merged, not pinned | fits | fits, the pin itself can fail | fits, the pin itself can fail | fits |

## Adopted

| What changes in the plan and where | Why |
|---|---|
| No number and no new field in `LaunchFacts`. `sendBeforeStart` notes which changes there are, waits for those and answers with the ones that stayed. The first look (tick, named launch, wake-up) judges only these, through the existing `observed` of `unpublishedPlan`. The second look passes none. `verifyStart` no longer asks about unsent changes, only whether the plan can be read | Fowler, Beck. When the first look passed, nothing older is left, so every later question has the same answer. Also right for workers an older version launched |
| `StartFacts` loses `shared` | Kingsbury: a new phase that shares files with this one stops the start at the cut. No other reader. `readySet` in `verifyStart` still sees a sibling that is in progress or goes first |
| Main's pin is tried once more | Kingsbury (probed), Hamano: `pinDefault` (`publish/snapshot.ts:51`) fails when somebody else moves `origin/main` between its two steps. Always merging main exposes every cloud start to it |
| A conflict with main also refuses when a producer is waited for as deployed | Hamano: `missingCode` skips those (`crew/start-evidence.ts:26`), and the start needs that code |
| The brief gives the order after a conflict: arrive, merge main with an explicit fetch, push, then the machine and the reading. Main's phase file then wins over the text in the brief. It allows this merge explicitly | Hamano, Beck: `cloud-brief.ts:110` forbids other merges, and `cloud-worker.md` wants the arrival first |
| `preparedLane` goes, every cloud lane gets the merge checks | Hamano: every lane can now hold a fresh merge |
| `cloudPhaseObjection` no longer minds missing text. Text sources are the start commit, the overseer's folder, main, then the board | Beck: `briefFor` always finds one. The lane's folder equals the start commit, because unsaved edits refuse before |
| Worker startup compares with the published plan and ignores what else is unsent | Kingsbury: `context/worker-startup.ts:52` sends a worker through placement again because of any unsent change |
| A change that stayed says that it is sent by itself | Beck, Kingsbury |
| Tests: a change published and one only saved between claim and cut, a save during the wait, an unsent change of the claimed phase itself, main moving during the pin and at the cut, a deployed producer with a conflict. The conflict case asserts tips, no markers and the named files | all |

## Not adopted, and why

- **Keep the number, strict without it** (Kingsbury) — his reason was the claim in another process. It isn't needed once that claim doesn't ask.
- **Compute the compared facts and `unread` from the published plan** (Fowler) — without `shared` what is left is this phase's own waits, the owner, the spec branch and its producers. A change of those is a change of this start. It is refused once and tried again on the next tick. The overseer's reading of a changed plan is a rule of its own.
- **Skip `phasePublicationProblem` when placed** (Beck) — it sees only unsent commits of this very phase, whose worker would start on work that origin lacks.
- **Skip displaced ticks later** (Fowler) — one has to be saved, sent and lose within one start. Kept in both looks, gone from `verifyStart`.
- **The gate for unpublished documents** (Fowler: `crew-launcher.ts:25`, `tick-crew.ts:95`) — it waits for documents and not for plan changes, came with #189 and starts again by itself. Its last question can still stop a start when a document is saved while the folder is made. Named in the hand-off, not changed here.
- **Imported old changes have lower ids** (Kingsbury) — no longer matters, the noted changes are remembered one by one.
