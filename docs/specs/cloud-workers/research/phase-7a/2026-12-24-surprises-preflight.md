---
date: 2026-12-24
phase: 7a
slug: surprises
---

# Phase 7a: the surprises of the trial, what the code says, and the working plan

Paths under `skills/spec/tools/`. Written before any code. The surprises: `research/phase-6a/2026-12-24-three-phases-with-the-command.md`.

## Findings

1. **A dead start gets the patience of a worker that works.** `isQuiet` (`crew/rules/cloud-times.ts`) asks for 45 minutes since the start and `silenceOf` for 30 more. Only a start without an *answer* has the
   15 minutes. Claude answers a start before the setup script runs, so a dead machine is always "started".
2. **Nothing connects one dead start with the next.** `stayAfter` (`crew/rules/cloud-places.ts`) keeps each phase here after it, one by one. `roomInCloud` (`commands/crew/cloud-filling.ts`) gives its place to the
   next phase, so a crew with a number walks its whole queue through a broken environment.
3. **An unknown limit counts as 0%** (`isLimitUsed`, `runtime/claude/weekly-limit.ts`). Claude's cache is up to a day old there. Tried on December 24: `claude -p "/usage" --no-session-persistence --safe-mode` takes
   7 seconds, leaves no session behind and writes a new value into the cache. It asks nobody again within about a minute.
4. **`root` in `cloud-steps.ts` is not the main folder**, though its comment says so. It is the folder the overseer sits in, often a lane. Git ignores `.claude/settings.local.json`, so a new lane has none.
   `folderOf` in `crew-workers.ts` knows the main folder.
5. **`crew-commands.ts:39`** has one text for four reasons.
6. **`OLD_PLUGIN` and `RESTART_THEM`** say "restart" only.
7. **An answer has a name and no role.** `answerById` writes the git name, whoever decided. The tick already tells the overseer to add `(overseer: <why>)` to its own decisions, but `answerText` puts
   the person's name before it.

## The working plan

- **Arriving has its own time.** Until its first push a worker is quiet after 15 minutes, hears a text of its own ("the setup may have failed, begin now"), and is closed 15 minutes later. In the trial one message
  woke the dead one. `crew overseer` says "has not shown itself yet" instead of "working".
- **One hold for the filling.** `cloudHold(run, workers, deps)` gives the reason why a crew sends nobody by itself: the limit, or that the newest cloud start of this project whose fate is known didn't arrive (it is
  late now, or was closed less than an hour ago). `roomInCloud`, the second look before the claim, the tick's lines, the preview and the wait all ask it. `limitNear` in the last look becomes `cloudHeld`.
  It ends by itself: a push of any cloud worker of the project, or the hour. Only the filling stops. Work goes on here, and what a person names still goes.
- **The limit is asked when it matters.** Before a crew with a number chooses, and before a launch by hand prints it, a value that is unknown or older than an hour is renewed with `/usage`, by one process at a time and
  at most every ten minutes (a hub lease). Still unknown: the crew goes on, as its workers here do, and the line at each start says "not known".
- **Claude is started from the clone's main folder**, so one `.claude/settings.local.json` there is enough. `oversee-crew.md` says where the id goes.
- **The wrong folder:** "this chat works in X, and this crew command is for Y. Start this session in Y".
- **Both texts** say: restart, and load the skill again, because a resumed chat goes on with the old one.
- **`question answer … --as-overseer`** writes the answer as `the overseer of <name>`. It is refused for a gate. The cloud worker reads that its overseer decided it and that it approves nothing. The tick prints the flag in
  the line for the overseer's own decisions. No new field: older plugins read the name as text.

First test: a pure rule test in `cloud-step.test.ts`: a worker that never pushed is "nudge" at 15 minutes and "close" at 30, one that pushed keeps 45 and 30.
Then `cloud-filling.test.ts` through the real tick, and the simulator gets machines that die in their setup.

## Forks

None. Unknown limit after asking is a taste call: listed under *Say if wrong*.
