---
needs: [5]
pr: C
---

# Phase 5b — The move is safe beside working and abandoned crews

**Goal:** The move into the hub can happen on a computer where some crews work and others were left behind months ago.

**Outcome:** the update can't jam a project's crews and doesn't wake old ones up. Without this, PR C can't ship.

**Files to touch** (under `skills/spec/tools/`):
- `crew/move/move-clone.ts`, `crew/move/move-crews.ts`, `crew/move/old-runs.ts`
- `commands/crew/open-crews.ts`, `tick-crew.ts`, `show-crew.ts`, `start-crew.ts`, `proposed-readiness.ts`, `commands/ready.ts`
- `technical.md` §8

## Implementation guidance

A rehearsal on December 23 moved copies of all three projects (code at `6a440251`). All 40 runs and every closed launch came across, 13 kills changed nothing, and older versions refuse to write afterwards. Two things went wrong.

**1. The move jams.** A clone waits for an old worker. `crew tick` there prints "Moved to the hub" and "has no crew. Next: crew start", somebody follows that, and then the old worker ends. From then on every crew command of the clone fails with `UNIQUE constraint failed: index 'one_open_run'`, and the older version is refused too, so nobody can go on. `save` in `move-clone.ts` inserts the old runs without looking for an open one. `tick-crew.ts` and `show-crew.ts` answer "no crew" before they look at `heldUp`, and `start-crew.ts` never does.

**2. Old crews wake up.** 13 runs of CRM say `state: running`, and two are in use. One tick later the coordinator started workers for three of the abandoned ones and filled all six slots. `old-runs.ts` keeps `running`, and `crewsAtWork` (`crew/crew-store.ts`) starts work for every such run. In the old files a crew starts work by itself only with a grant, the section `## Delegated successor`. On December 23 exactly the two crews in use had one. A paused crew goes on when its overseer resumes it.

Reading has to be free of effects because people and agents try new code in real projects. `ready` goes through `inCrews`, which moves.

**The scripts** are in the main checkout, `.git/evidence/fast-spec-operations/move-rehearsal/`: `repro-stuck.sh` replays the first problem, `build.ts f`, `host.ts` and `run.sh` the second, `killtest.sh` and `compare.py` the rest. They use paths of the first rehearsal, so set your own folder. Keep their guards: a sandbox (`guard.sb`), throwaway `HOME` and `SPEC_HUB`, fake `claude`, `codex` and `gh`, and a local origin. Never run this branch's tools in a real project.

**Decide and write down:** a Codex worker nobody can read counts as not running, so it is moved and then refused. §8 does that on purpose, so that the wait always ends. Check that such a worker keeps its place and that the next command names it.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
