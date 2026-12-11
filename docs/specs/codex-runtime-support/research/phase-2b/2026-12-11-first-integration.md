# Phase 2b in progress · 2026-12-11

## Integration

The local branch is `feat/codex-runtime-support` in `~/claude-worktrees/spec-driven/codex-runtime-support-integration`. Launch each worker in a separate clone of the latest green integration commit. Verify its starting SHA. Merge a clean worker branch into a verification branch, run combined checks, then fast-forward the integration branch only on success. Keep the checkout fixed for the entire test run.

Three workers started at `97a302b` and contributed PR observation, session attribution and claims. Two fresh workers started at `d2f2395` and contributed flight rows and the board loader. The original B checkout is intact. The F and H release excludes 2b.

## Verified locally

At `36ae3f6`, typecheck and 2,232 fast tests passed. The full suite passed 2,775 tests with zero failures. Its one skipped Git tripwire assertion ran in the fast suite. The combined fixture in `skills/spec/tools/tests/board-joined-golden.git.test.ts` verifies both storage modes, source outage, displaced claims, one read per source, session attribution and PR projection.

## Next work

Use `loadRuntimeBoardInputs` with explicit readers and origin evidence. The mixed fixture shows the call sequence through `attributeRuntimeSessions`, `runtimeFlightRows` and `attachRuntimePrs`. Retain the complete candidate set until attribution is finished. Missing remote evidence is distinct from an empty origin.

Finish remaining lanes, attention, owner, person and tree views and versioned output. Wire named status, context, list and board to an observation-only native path. Verify installed behavior including offline and queued edits before checking off the phase. The APIs have source and disposable Git evidence only. The pilot still excludes shared claims, writes, launches and crews.
