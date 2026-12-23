# In-flight state

**Session ended:** 2026-12-23
**PR group:** C, phases 3 to 5, 5b and 5ba. Every task is done. Phase 5a waits for the release.

## Before the PR opens

- The pre-PR checks in `pr-opening.md` are not ticked. `bun run verify` has to pass on the candidate.
- The check with the most risk is done: the move ran on copies of all three projects and older versions refuse to write afterwards, see `research/phase-5b/2026-12-23-5b.6-rehearsal.md` and, on newer code, `research/phase-5ba/2026-12-23-5ba.6-rehearsal.md`.
- Never run this branch's tools in a real project before the release. A command that changes something moves its crews for good. Set `SPEC_HUB` and `HOME`.
- The version is still 2.100.0. Bump it with `bun scripts/version.ts --set`.
- The release note starts with: running crews finish first, then every session restarts. Crews that nobody directs any more come in paused, and the first command in each project names those that worked before.
- For the day of the update: the Codex worker on `lead-alerts-worth-answering` 12 keeps one of the six slots. Ask Anton whether it is over, then `crew give-up execute lead-alerts-worth-answering 12` in CRM.
- `spec-board/base` and `spec-board/record` stay (150 MB in CRM). The release that deletes `crew/move/` has to delete them too.

## Known and left

Live rules without a fast test, found when the deletion was reviewed. None is known to be broken.

- `runtime/codex/ordinary-crew.ts`: the whole path of a Codex worker, a second Codex session in its folder, and the saved shutdown (`saveShutdown`). The row it gets and its claims are tested.
- `commands/crew/spec-branch.ts`: the refusals of `startSpecBranch`.
- `commands/crew/crew-board.ts`: a crew doesn't finish with a worker out or a question open. Delivery blocks the tested case first.
- `crew/watch-crew.ts`: a free slot ends a wait. `atOnce` in `tick-crew.ts`: several starts at a time.
