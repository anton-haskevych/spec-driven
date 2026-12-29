# Findings that change the plan

- In the assigned base, hub/change.ts:170 deletes every path omitted from a write. workspaces/scan.ts:53 omits failed reads before the timeout result. A different head also bypasses the timestamp guard. File check time cannot order observations without files.
- board/load.ts:124 starts full status before it knows the mainline. commands/crew/observe-board.ts:26 discards the requested spec. claims/world.ts:129 filters after the scan. Joined activity comes from branches and the record at board/joined-activity.ts:21.
- crew/actions/launch.ts:60-87 withdraws several ways before the saved issue. crew/rules/cloud-destination.ts:30 holds ordinary profiled withdrawals, crew/closed-work.ts:57 checks moves by sentAt alone and crew/rules/cloud-places.ts:17 prefers local for an unsent attempt. Changing one leaves another scheduling path.

## Caller trace and design

crew/actions/tick.ts:46 settles then asks crew-board.ts:105 to choose. selectionWorld and selectWork predict and secondLook checks after placement. cloudLaunch checks before claiming, then cloud-steps.ts:115 checks the exact refs and checkout at cut. Keep this sequence. Clean architecture and SOLID put scan I/O behind AsyncRunner, per-target decisions in pure rules and cache comparisons in the transaction. Use typed incomplete reads and launch evidence so rendering never decides eligibility. runtime-boundaries.test.ts:100 and module-boundaries.test.ts:53 enforce pure rules but cannot see stale data. hub/change.ts has 243 lines, board/load.ts 236. Extract storage or readers if needed.

## Amendments and defaults

1. First control two looks at the same clone in board-folder-look.test.ts. Finish the newer one before an older timeout. Expect edits and newer head to survive. Compare prior observations in the writer and evict only from confirmed listings.
2. Keep the complete graph. Narrow named file reads, reuse compatible history, avoid publishing partial data as full. Return incomplete paths to scheduling. Hold matching branch, checkout, file plan or shared paths and unknown ownership. Preserve strict callers.
3. Mark proven transient failures before issue explicitly. Reconcile original identity, branch and claims before normal scheduling on the original profile. Retain holds on ambiguity, provider refusal or changed policy. Exercise a real tick with independent work and verify the simulator detects a broken rule.

## Forks

None identified.
