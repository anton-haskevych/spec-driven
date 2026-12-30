# Phase 2: plan before code (2026-12-30)

Paths are under `skills/spec/tools/`. Read at `36f475153`.

## Owners

| Decision | Owner after this phase | Today |
|---|---|---|
| Who runs a kind, here and in the cloud, by itself or named | `ready/who-runs.ts` (new, pure) | `!phase.code` at `commands/crew/start-check.ts:91`, `crew/pick.ts:124`, `crew/verify-start.ts:68`, `commands/crew/tick-selection.ts:219`, `commands/crew/before-start.ts:40`, `ready/release-graph.ts:36` |
| The words of a refusal | the same file. The caller passes the `crew direct --spec …` prefix, which `commands/crew/tick-result.ts:26` builds | two copies |
| Where a phase works | `placeOf` / `layout.ownPlaces` | start check, verify start and `cloudLane` still look in `layout.groups` |
| Whether a setup or check phase landed | `crew/own-place-landed.ts` (new), from `trees/own-tree-facts.ts`, which decides the same for cleanup | `crew/read-landed-work.ts:111`: no code means shipped |

## Changes

1. **Table.** `here`: code, setup, check by themselves; design, ask never. `cloud`: code by itself, the rest never until phase 7. No kind: an answer of its own, never. Only setup and checks with `needs-merged` or `needs-deployed` are named-only. Code that waits for a merge starts by itself as today. Going on after a break counts as named. `phaseWork` moves to `core/work-kind.ts`.
2. **Picker.** `continuations` and a named target count as named. `PassedOver` gets `work kind` instead of `task phase`.
3. **Start check.** Asks the table for the place asked for, before `launch-worker.ts:95` saves a declined cloud start. Own place: its branch, no review, no lane. A babysitter's claim doesn't hold it. `StartFacts` gains `work`.
4. **`verifyStart`, `cloudLane`** read the own place's branch, else the group.
5. **Cloud.** `whyHere` gives a stay with the table's reason, `cloudPhaseObjection` refuses a named one.
6. **Landed.** A done phase with a place of its own is landed when it has no folder any more, or when its folder's head is in a tip of origin, none of its own documents is missing on main and no document is uncommitted. Otherwise `unfinished`, `missing: "finish"`, which is offered again like a merge-back. While `sessions/closings.ts` still has the phase, its work is being sent, so nobody starts for it.
7. **End line.** `<spec> <phase> finished · <evidence> · <n> files stay on work/… and don't ship: …`. Leftovers are `ownCommitPaths` without main, the spec's other branches and the released heads.
8. **Close.** `prFact` isn't asked for a branch that is an own place, so `no-pr-group` never comes up.
9. **Release line.** For every spec in scope: `Release check: <spec> <phase> can be verified now. Next: crew launch execute …`. Silent for phases with a worker, a claim or a relaunch.
10. **Launch.** `launch.work` from `StartFacts`, through `Told`, in `launch-ports.ts` `folder`, which the cloud launch uses too.
11. **Brief.** A note for each needed code phase whose commits the folder's head lacks, with its branch: `phaseCommits`, `reachedOn` and `hasLanded` against the head. A finishing worker gets its own sentence in place of the merge-back one.
12. **Words.** `phases/tick.ts`, `ready/render.ts`, the guides, `worker.md` and `without-code.md`.
13. **Simulator.** Its plan gets own folders for setup and check, and one phase of each kind.

## First test

`crew-tick-step.test.ts`, "a check beside it": the picker offers the check beside a running setup phase. It fails today with `task phase`. Then the whole way in `lane-world.ts`: tick, worker, message, stop, end line, with and without a shared branch.
