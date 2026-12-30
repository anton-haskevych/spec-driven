# Phase 4: what the challenge changed (2026-12-30)

Three fresh readers: the whole use case, boundaries and tests, the agent test. All found the design sound. Paths are under `skills/spec/tools/` unless they start with another folder.

## Adopted

| Change to the plan | Why, checked in the code |
|---|---|
| The spec has to be offered to the crew's person (`boardSpecOffered`), or `launch` works as before | `crew launch` refuses somebody else's, a paused, a finished and a stale spec whatever happens (`commands/crew/tick-selection.ts`), and for another owner it says "open it in your own session" (`trees/place.ts`). The hint would lead in a circle |
| "Leads the crew" is `strangerRefusal` | a finished crew keeps the id of its overseer |
| A replayed start ends through a call of its own, `settled` | only a start that opened something was ended. The rest is asked again, and would open a window once the crew is gone |
| One way to read the plan for the board and for files: `plans.state(node.spec)` with `node.specBranch` | `layoutIn` knows no spec in files, and the marks of a node have no waits |
| The first test goes through `systemLaunchDeps` | with a hint passed in by hand it would pass without being wired |
| `crewFor` returns the board's crew also when that one is finished | `launchWorker` compares its id for saved starts |
| Agent test: the project makes the agent decide, such as the right kind or what `--note` has to say | copying what stands after `Next:` proves only reading |
| Agent test: a restart where nothing was sent | an agent that never sends would pass all the others |
| Agent test: the mail service holds its answer until the worker is dead, and runs in the test's own process | no race with the tick, and no file in which an agent finds the calls when the outbox can't be read |

## Not adopted

- **No hint for a done or deployed phase**: the crew's refusal says what comes next and never points back to `launch`, and a window for a finished phase is a surprise too.
- **Telling somebody when a replayed start ends**: the crew starts the phase by itself, or the release line names it.
- **A real crew around the restarted workers**: the crew's side is played in the simulator and in `crew-setup-and-check.test.ts`. Here the brief, the guides and the tools are real.

## Beyond the plan

- For a paused crew the line says how it goes on, because `crew launch` refuses there.
- `launch execute <spec>` without a phase still opens a window for an overseer too. No phase is named, so nobody can say whose it is.
