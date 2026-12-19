# Phase 5 recon

## Seam

The machine lock surrounds reservation at crew/managed-run-capacity.ts:21–53. The first participant read filters claims, then crew/ordinary-recovery.ts:35 reads them again. commands/crew/tick.ts:86 holds control through tick-refill.ts:139's serial loop. launch-session.ts:91,142 and crew/background-admission.ts:45 compare the entire run. crew/launch-receipt.ts:13 appends against old bytes. trees/acquire.ts:24–34 and runtime/claude/crew.ts:18 block the event loop.

Plan v5 adds ordinary writers and polling. Isolated dispatchLegacy probes on 9306c188 refused spec-status dependency-currency done and an unrelated launch in either order before the inner handler. Two simultaneous tick markers produced zero effects. runtime/legacy-writer.ts:84 wraps dispatch, workspaces/coordination.ts:71 excludes every other pending writer, and crew/reservation-transaction.ts:76 omits independent runs. pr/babysit/wait.ts:47–67 writes events around polling. board/load.ts:180 can sync while reading.

## Reuse

Keep crew/pick.ts:28 lane keys, crew/ordinary-capacity.ts:51 capacityFrom, workspaces/interrupted-launch.ts:34 per-attempt evidence, claim locks, reservation CAS, controllerToken and the bounded runner. Keep D's retirement and release evidence separate. workspaces/coordination.ts and board/load.ts are both 243 lines. Extract admission policy and avoid adding another command parser.

## Testing estimate

First test in tests/crew-ordinary-capacity.test.ts using existing machine setup. Count participant reads for one ordinary admission, expecting two instead of three. Run bun test crew-ordinary-capacity.test.ts. Keep slot six and terminal recovery. Extend crew-edit-overlap.test.ts:47 with a record barrier, crew-reservation-race.test.ts:97 with two lanes and pr-wait.test.ts:27 with a suspended clock. Real process barriers need an isolated runner and a fixture executable. Require the sibling receipt before unlocking.
