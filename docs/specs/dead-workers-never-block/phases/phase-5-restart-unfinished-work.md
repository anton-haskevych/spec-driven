# Phase 5 — Restart unfinished work

**Goal:** a dead worker's unfinished phase starts again in the same folder, with the next worker informed, and stops after two tries without progress.

**Outcome:** unfinished work continues by itself, nobody is surprised by leftover edits, and endless retries stop · reuses the release facts as the count · low risk.

**Files to touch:**
- `skills/spec/tools/crew/attempts.ts`, `crew/closed-work.ts`, `crew/left-work.ts` (new)
- `skills/spec/tools/launch/place-for-launch.ts`, `crew/brief.ts`, `context/worker-startup.ts`, `trees/uncommitted.ts`, `trees/acquire.ts`
- `skills/spec/tools/commands/crew/tick-selection.ts`, `commands/crew/tick-ports.ts`, `crew/tick-step.ts`
- `skills/spec/oversee-crew.md`, `skills/spec/execute.md`

## Implementation guidance

Several paths refuse a folder with edits: published handoffs, shared lanes and withdrawn launches. Change only the case where the earlier worker is proven ended and the same phase continues in its own folder. A different phase in that folder still waits.

The notice names the count and the first paths, never file contents. If the folder cannot be read, do not launch.

The two-try rule is `attemptsWithoutProgress` in technical.md. Two `LaunchReleased` facts in a row for one phase, with the same progress and the same head, stop the retries. Uncommitted edits do not count as progress. An explicit `crew launch execute` with a note starts it again and is not limited.

"Stopped before claim" relaunches without a limit today (`crew/tick-step.ts:39-41`). It uses the same count.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

- Partial work without a handoff note is not offered today (`commands/crew/tick-ports.ts:53-70`). It must be, once the worker is proven ended.
- A phase that is done but has not landed is offered again too, only to merge it back.
- Settlement writes `Continue phase` for a done phase that is not merged back, and nothing can launch it yet. `readySet` skips done phases (`ready/ready-set.ts:21`), so `canContinue` (`commands/crew/tick-selection.ts`) and `evidence` (`commands/crew/targeted-launch.ts`) refuse it. (`launch/published.ts:36` does too, but no crew launch goes through it, so it stays.) Give them one explicit "merge back" reason and test it through a launch.
- `sharedLaneProblem` holds a continued phase whose own folder has edits or an unpushed HEAD, when it shares files with a built phase. Only the settled worker's own folder is exempt.
