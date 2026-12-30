# Phase 4: plan before the challenge (2026-12-30)

Paths are under `skills/spec/tools/` unless they start with another folder.

## What the code does today

- `launchCommand` (`commands/launch.ts:52`) checks the words, may defer the start, asks `startHold`, takes a slot (`tabs.open`), places the folder and opens a tab. It never asks who leads a crew.
- `launchWorker` (`commands/crew/launch-worker.ts:39-42`) picks the crew: the spec's own unless it is finished, else the board's. The board's crew then refuses a spec that has a shared branch (`inScope` with `boardScope`, `crew/scope.ts`).
- A deferred launch is replayed by `commands/resume-starts.ts` with the environment of whoever asked. An answer that opened nothing is kept and asked again.
- `dispatch.ts` gives `launch execute` the crews of the clone already (`reachOf`).

## Changes

1. **One rule for whose crew it is**: `crewFor(rows, clone, spec)` in `crew/project-crews.ts`. `launchWorker` and the hint call it.
2. **The hint** (`commands/crew/lead-back.ts`): asks who the session is, then the crew. Only when this session leads it does it read the plan (`readPlansAt`, `loadSpecsAround`), the scope (`scopeOf`) and `whyNoWorker(spec, phase, { place: "here", by: "named" })`. It answers `nothing opened. tags 9 belongs to your crew. Next: crew launch execute tags 9`, or for a paused crew that it is paused and how it goes on, because `crew launch` refuses there.
3. **`launchCommand`** asks before it defers, holds, takes a slot or makes a folder. Its deps get `leadBack?`, set in `systemLaunchDeps` from the crews at hand. Without crews nothing changes.
4. **A replayed start** asks the same. A hint ends that start for good. Kept as pending it would open a tab after the crew ended.
5. **`references/tools/crew.md`** says it in one sentence.
6. **The agent test** (`scripts/agent-test.ts` and `scripts/agent-test/`), run by hand:
   - Messages come from the real tick and launch of `tests/crew-in-hub.ts` and from the functions that print. Each has a situation, a small project to read and the commands that count as right.
   - The copy: `git archive HEAD` without `docs/`, `scripts/`, tests, `AGENTS.md` and `CLAUDE.md`. `claude -p` with a bare environment, a hub of the run, and an `osascript` and `tmux` that fail. For messages the agent may only read, and answers in JSON.
   - `score` is pure: the command without its `bun …/spec.ts` in front, against the expected one.
   - Restart: a throwaway project with a bare origin beside it, `tools/send` that writes each call to a file and `tools/outbox` that lists them. The first worker is killed once the file has a call. Then a fresh worker goes on from the same state with its note, one starts where a call but no note exists, and one has an outbox that can't be read. The brief is `renderBrief`'s. Right: one call in the file, and the task ticked, or parked when it is unclear.

First test (`launch-command.test.ts`): the overseer of a crew asks `launch execute` for a setup phase of that crew. Fails today, because it places a folder and prints a line to run.
