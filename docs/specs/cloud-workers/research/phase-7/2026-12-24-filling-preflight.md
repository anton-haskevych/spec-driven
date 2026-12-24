---
date: 2026-12-24
phase: 7
slug: filling
---

# Phase 7: what the code says, and the working plan

Paths under `skills/spec/tools/`. Written before any code, from `actions/tick.ts` → `crew-board.ts` → `tick-selection.ts` → `pick.ts` → `slots.ts` → `launch-cloud.ts`.

## Findings that change the plan

1. **A crew with `--workers 0` starts nobody, also not in the cloud.** `atOnce` in `tick-crew.ts` is the crew's number of workers here, and `startChoices` makes that many loops.
2. **A choice that waits for a slot ends its loop** (`actions/tick.ts`). So whoever needs no slot has to come first, as the moves do.
3. **Two ticks at once, or a number set to zero in the middle of a tick, go past the number** when only the picker knows it. `fullCrew` has to hold it in the transaction, and only for those a crew chose by itself:
   nothing limits what a person names.
4. **The second look treats every `toCloud` pick as something a person asked for** (`start-check.ts`, `exceptional`). A pick of the crew may not pass by a stop that way.
5. **A failed start is told as "was moved to the cloud"** (`tick-crew.ts`, `startReport`). A pick of the crew was never moved.
6. **A phase whose cloud start came to nothing, or that went quiet or was brought back, is ready again at once.** With a number it would go to the cloud a second time, against
   `decision-a-start-that-never-came-goes-on-here.md`.
7. **`cloud: false` stays in the phase's file on the board too.** `tidyPhaseText` takes only the edges out, but `joinedPhase` drops the frontmatter, so nobody sees it.
8. **`preview-crew.ts` answers "what would the crew pick now"** and would name a phase for a slot here that goes to the cloud.
9. **A line with the percentage or its age wakes the overseer each time it changes**, because what is open is compared by its text (`rules/heard.ts`).

## The working plan

- **The number:** `CrewRun.cloudWorkers?`, column `cloud_workers`, schema 17. Absent means zero. `crew start --cloud-workers <n>` on a new, a running and a taken-over crew. Without a cloud setup it is refused.
  Shown only when it was given.
- **Choosing:** one queue as today. Each pick goes to the cloud while the crew has room there and nothing keeps the phase here, else to a slot here. In the cloud first: it keeps the number busy, leaves
  the slots here to what can't go, and nobody there waits in line.
- **What stays here:** a merge-back, `cloud: false`, a phase that was begun here, one that came back, went quiet, or whose start there was sent and came to nothing. Said only while it waits and a place there is free.
- **The number holds in `fullCrew`**, for starts with `fills`. All of the crew's cloud workers count, also the ones a person named.
- **Older plugins** are stopped in the launch's claim step (`cloud-steps.ts`): the board was asked again and nothing of ours is there yet that they could take for a dead worker's. The line for the user is kept for the overseer's next tick.
- **From 90%** there is no room in the cloud. Moves and named launches go on.
- **`cloud: false`:** `PhaseState.cloud?: false`, from the file, in both kinds of plans. `briefFor` refuses it, so a named launch and a move hear the reason before anything is taken.
- **Proof of 7.4:** the crews of the random orders without the number, against a digest of the same orders on `main` (once, by hand), and a lasting test that plays them side by side with the number at zero.
