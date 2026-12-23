# Phase 5 — Workers and slots move into the hub

**Goal:** Runs, workers, slots and the queue live only in the hub.

**Outcome:** crews stop getting stuck on old notes, locks and half-finished launches, and specs no longer block each other's launches. Highest risk of the spec: restart all sessions after this release.

**Files to touch** (under `skills/spec/tools/` unless noted):
- `crew/crew-store.ts`, `crew/run-notes.ts`, `crew/move/`, `crew/rules/entering.ts`, `crew/actions/tick.ts`, `crew/worker-ports.ts` (built, no caller yet), `crew/read-workers.ts`
- `crew/*`, `commands/crew/*`, `commands/{claim,launch,trees,context}.ts`, `context/worker-startup.ts`, `trees/prune-guard.ts`, `plan/revision/assignments.ts`, `runtime/codex/{ordinary-crew,ordinary-work}.ts`
- `skills/spec/oversee-crew.md`, `crew-brief.md`

## Implementation guidance

Done: the stores with the simulator's steps on them (5.1), the version gate (5.9), and without a caller yet the move, the rule for entering a phase, the tick, all ports, and the first new command. `research/phase-5/` has the map of every reader and writer, which of crew's 84 files go or stay, and what the council decided.

**Order from here** (council of December 23, `research/phase-5/2026-12-23-5.2-council-plan.md`). The new commands are built beside the old ones, on rows only, and one small commit switches all entrances. The branch works after every commit, and nothing is released before the last step.

1. **Shared tick and ports: done, without a caller.** `crew/actions/tick.ts` is the tick, and the simulator plays that one. `crew/worker-ports.ts` asks hosts, folders and the board about a worker, `crew/launch-ports.ts` places and briefs one (through `crew/prepare-worker.ts`, which today's launch uses as well), `crew/move/move-ports.ts` does it for the move. `toldTo` and `objection` of the launch ports come from the command: what the overseer wrote, and `startCheck` asked again. An edit in progress stays with the caller, not in the row.
2. **Values first: done.** `selectWork`, `completionProblem`, `decisionScope`, `boardScope`, the plan inspection, `deliveryNotices` and reviews take values. `commands/crew/start-check.ts` is the check before a start, `targeted-launch.ts` only reads the old files for it. What the old side adds from its text is `decidedIn`, `inspectionIn` and `sentForIn`. On rows the same facts are `closedWork(...)` alone, `{ reader: overseer, note: run_notes.plan }` and `launch.review`.
3. **New entrances,** each with the tests of the command it replaces moved over in the same commit.
   - Done: `commands/crew/start-crew.ts` (start, takeover, pause, resume, hand off) on `crew/project-crews.ts`, which opens the hub for one command. `crew/at-work.ts` says who is at work, for the tick, the launch and the preview.
   - Done: `commands/crew/tick-crew.ts` (the tick with finish, release and report, `crewPass` for the coordinator's own pass), `launch-worker.ts` and `message-worker.ts`. They share `crew-board.ts` (what the board says to one crew), `crew-workers.ts` (all ports, ready to use), `asking-crew.ts` (a crew's rows as the picker wants them) and `second-look.ts`. `crew/settle-ended.ts` gives back claims and Claude's idle sessions, `crew/ended-work.ts` writes the line about an end, `crew/rules/heard.ts` decides what the overseer has heard.
   - Done: `claim take`, release and tabs. `commands/claim.ts` and `commands/launch.ts` are the final commands already. They talk to a port (`claims/phase-places.ts`), answered by `placesInFiles`/`tabsInFiles` today and by `placesInHub`/`tabsInHub` (`commands/crew/phase-places.ts`) after the switch. So the switch only changes `systemClaimDeps` and `systemLaunchDeps`, and deletes `commands/claim-files.ts` and `passOn` with it (`--continue` needs nothing, the last worker of a phase says it).
   - Done: the wait. `commands/crew/wait-crew.ts` compares the crew with its last look (`crew/watch-crew.ts`, `crew/last-look.ts`), which the tick saves as `run_notes.seen`. While somebody holds the lease `COORDINATOR` (`crew/coordinator-turn.ts`) it ends only for `news` in `run_notes.told` or a change of overseer.
   - Done: the coordinator. `crew/coordinate-crews.ts` is its loop, `commands/crew/background-ticks.ts` starts it (`startCoordinator`), gives it its ports and runs one tick of a crew in a process of its own (`tickOnce`). `coordinator-main.ts` has the two new modes `--coordinate` and `--tick` beside the old ones. A run knows its overseer's Claude folder (`home`).
   - Done: what the overseer calls beside that, each in its own file under `commands/crew/`: `show-crew.ts` (`crew overseer`), `check-worker.ts`, `direct-crew.ts`, `ship-crew.ts` (release and continue), `preview-crew.ts` (for `ready --order` and a proposed plan), `crew-questions.ts` (`crew ask`, `crew answer`: new commands, because the overseer edits the run file by hand today).
   - Next: how a crew's worker enters, for both apps. `crew/assignment.ts` is what its first commands need (`Assignment`, `startsOn`), and `context/worker-startup.ts` takes it already. Missing:
     - The same from its row: the row that occupies this folder, belongs to a crew, matches `startsOn(args)` and is this session's, or is `uncertain` with this title. Person: `run.runner`. `head` and `progress`: `worker.launch`.
     - The writer lease for these first commands: `preparationScope` of the phase does what `pickupScope` did, and `current` asks the row again. `dispatchLegacy` takes a binding without a reservation already.
     - `placesInHub(...).enter` for `context`, `join` and `trees place` too, inside that lease, but only when such a row is there. A person's session gets no place by looking.
     - `ownershipCheck` with rows, after `lookAfter` on the session's own ended rows, so one that was resumed by hand gets its place back first (5.11).
   - Then the Codex entry (`ordinary-crew.ts`, `ordinary-work.ts`): the row by `codex-<thread>`, or by `thread` while it is `uncertain`. A row found that way has no `turn` yet, and without it nothing proves the assignment (`knownWorker`). The oldest turn of the thread is the one (`threadTurns` in `ordinary-history.ts`).
   - Readers of claims elsewhere (`trees`, `context`) get their evidence from `claimantOf` and `liveness` as `judge` in `phase-places.ts` does, and `startingWorker` from the rows in that folder.
4. **The switch** points `commands/crew.ts`, `claim`, `launch`, the coordinator and `codex.ts` at them and turns the move on. The command that moves can't hold its own writer lease, so the move runs before `dispatchLegacy`. `startCoordinator` runs after `crew start`, `resume` and `tick`. `crewPreview` has no hub of its own, so `ready` and `proposed-readiness.ts` have to open one for `previewCrew`. One test goes through the real entrances with a hub, a fake host and no Git: old files, move, tick, `claim take`, end, next phase starts. A second one lets the launcher die after sending.
5. **Delete** in green commits what `technical.md` §9 lists, the `knip.jsonc` entries of phase 4 and 5, and `SlotQueue.tail`. What is left of the old tests then protects file formats only.

**Rules for the switch.**

- A crew's worker keeps its row when it releases its claim, and `close` ends it. Only a person's session gives its place back.
- A tab keeps its place for ten minutes also when no terminal could be opened, because the user opens it by hand then.
- `ownershipCheck` refuses every write of a session whose row ended. A worker resumed by hand hears that before `enter` can give it its place back (5.11), so the check has to look at the host first.
- `workersOf` returns the workers of one project. After the switch it filters by project, because the hub holds the whole computer.
- Whoever releases the claim of an ended session takes `holdForRelease` (`crew/crew-store.ts`) first and gives it back after. A session that releases its own claim needs none.
- An overseer is known by its session. `--controller` is accepted and ignored, because a resumed overseer may have the old text in its conversation.
- A tick has no lock. "Has a worker already" is quiet.
- A crew's own tick reports what became of its workers, also when another crew's tick closed them: the rows that left since its overseer last looked (`run_notes.told`).
- `crew start` needs no observation first. `--replace <overseer>` is the user's word, an overseer that ended is replaced without it, an idle one is not. `--from` is ignored and no `Controller:` line is printed, so `oversee-crew.md` changes with the switch.

The coordinator keeps its job but holds its turn in the hub. Any version may take over, and every command works without it. A running crew with an overseer has automatic starts, there is no flag for it.

`overseer-continuity` waits for this whole spec (`ledger/decision-order-with-overseer-continuity.md`). It gets a new `runs.id` for every start and `finished_at`.

## Phase-local notes

- The Codex entry finds its row by `thread` while it is `uncertain`, which replaces its wait for a receipt.
- *Continue phase* and *Stood down* follow from the last worker of a phase. *Handled changes*, *Scheduling decisions* and *Inspected plan* are `run_notes.seen`, `told` and `plan`.
- Commands that only read skip the gate (`observation` in `legacy-writer.ts`). In a clone that wasn't moved they have to say so.
- **Dead today, delete without a replacement:** the non-automatic branch (`worker-authority`, `background-capacity`, `machine-accounting`), version-1 grants, *Pending final PR*, the reservation states `superseded`, `stopping`, `archive-pending`, `control-outcome-unknown`, and `heldPr`.
- `crew-members.json` goes here, so `clones` holds every known clone first. Phase 8 needs that list.
- Claims, the queue of unsent changes and the writer lease still live in files until phase 8. Commands that write them pass the version gate already.
- Update "Where state lives" in `AGENTS.md`.
- `hub/schema.ts` is at 3. No release has it yet, so its tables can still change without a migration.
- PR C's release note: running crews finish first, then all sessions restart.
