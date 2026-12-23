# In-flight state

**Session ended:** 2026-12-23
**PR group:** C, phases 3 to 5. Every task is done.

## Before the PR opens

- The pre-PR checks in `pr-opening.md` are not ticked. `bun run verify` passed on the last code commit of phase 5.
- **Nobody recorded that the move ran on copies of this repo's and CRM's real state folders**, or that an older plugin refuses to write afterwards. That is the check with the most risk. Set `SPEC_HUB` and `HOME`, and never use the real folders.
- The version is still 2.100.0. Bump it with `bun scripts/version.ts --set`.
- The release note starts with: running crews finish first, then every session restarts.

## Known and left

Live rules without a fast test, found when the deletion was reviewed. None is known to be broken.

- `runtime/codex/ordinary-crew.ts`: the whole path of a Codex worker, a second Codex session in its folder, and the saved shutdown (`saveShutdown`). The row it gets and its claims are tested.
- `commands/crew/spec-branch.ts`: the refusals of `startSpecBranch`.
- `commands/crew/crew-board.ts`: a crew doesn't finish with a worker out or a question open. Delivery blocks the tested case first.
- `crew/watch-crew.ts`: a free slot ends a wait. `atOnce` in `tick-crew.ts`: several starts at a time.
