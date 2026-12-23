---
needs: [5b]
pr: C
---

# Phase 5ba — Nobody is stuck while the move waits

**Goal:** While the move waits for older workers, everybody is told the truth and has a way on.

**Outcome:** on the day of the update your overseers don't go round in circles, and you see which crews were paused. Without this, PR C can't ship.

**Files to touch** (under `skills/spec/tools/`):
- `crew/move/move-crews.ts`, `crew/move/settle.ts`, `crew/move/old-runs.ts`
- `commands/crew/open-crews.ts`, `commands/claim.ts`
- `mainline/main-documents.ts`, `technical.md` §8

## Implementation guidance

A second, independent rehearsal on December 23 (code at `c290fa1a`) found both problems of phase 5b fixed. No order of commands lost or doubled anything, and 11 kills changed nothing. This is what it found instead.

**1. The circle.** An older worker is idle and still has its phase, because it asks something or forgot to give it back. `crew wait` says "The older workers here have ended. Run crew tick", `crew tick` says "1 worker of the older version still runs here. Next: crew wait", and `crew message` refuses with the same words. `stillInFiles` in `move-crews.ts` looks with `project: ""`, so the claim is never matched. New workers wait on the whole computer meanwhile. Fix the look, then give the reader a way on: name the session and say that it can be answered or closed there (`claude attach <id>`). Prefer that to teaching `crew message` the old files.

**2. A crew is paused and nobody hears it.** People close their sessions because the release note says so. A crew whose overseer is closed when the move runs comes in paused. That is right, but the move says nothing. Name only crews that had automatic starts, not the 22 that were left behind.

**3. A slot that never comes back.** `lead-alerts-worth-answering execute 12` is a Codex worker nobody can read. Its folder is gone and its spec has nothing open. It keeps one of the six slots, `claim take --take-over` is refused, and no command frees it. Never decide this automatically, because work that can't be seen may still run.

**4. The old copies.** `mainline/main-documents.ts` deletes them on the first read of main, also when only looking. 2.100.0 went on working, so this is only about not touching files of a session that still runs. That file comes from phase 7, so merge the shared branch first.

The scripts are in the main checkout, `.git/evidence/fast-spec-operations/move-rehearsal/`. `repro-loop.sh` is new. Run them as phase 5b did, on fresh copies in the sandbox. Never run this branch's tools in a real project.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
