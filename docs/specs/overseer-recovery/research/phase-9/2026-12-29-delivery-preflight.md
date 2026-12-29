# Scheduling five cloud workers, 2026-12-29

## Recon and findings

Paths start under skills/spec/tools. The export inventory used rg because the checkout has no ast-grep outline command.

1. commands/crew/tick-crew.ts:84 calls crew/actions/tick.ts:36 before selection. crew/actions/carry-cloud.ts:60 serially reads, lands and closes each worker. commands/crew/cloud-ports.ts:110 lists one branch again after sync/fetch.ts:66 has observed the project. First test will request two histories from one observation and lose one object. Current code lacks a batch and repeats network reads. Preserve all first parents in crew/read-cloud-branch.ts:10.
2. publish/merge-back.ts:47 and savedAgain call pushBranch even when origin has the work. The count helper treats failure as zero. crew/deliver-lane.ts:20 repeats landing. A lost deletion lease in commands/crew/cloud-ports.ts:163 can mark an unseen push swept. Prove containment before cleanup.
3. crew/pick.ts:45 groups a whole spec unless a shared layout is present. crew/scope.ts:23 excludes such layouts from board crews. tests/simulator/plan.ts:55 selects only one spec. Admission must check actual group branches, file conflicts and ownership.
4. core/run.ts:50 blocks in spawnSync. A promise cannot isolate it. crew/coordinate-crews.ts:29 already watches distinct runs independently. core/run-action.ts:38 saves against the observed row. Keep both. tests/module-boundaries.test.ts and tests/runtime-boundaries.test.ts guard imports, not liveness.

## Amendments and defaults

1. Put batch observation and missing-object recovery in infrastructure, separate from board transfer. Keep report decisions in existing rules. Cache exact history only.
2. Protect both lane saves and merge counts. Retain confirmed delivery evidence across failed cleanup while the assignment still owns its claim. Recheck worker identity and stops.
3. Split pure eligibility by destination from actions. Keep worker turns, use bounded rounds, isolate blocking production Git from the scheduler, serialize shared writes and let tick settle and choose while another destination waits.
4. Exercise named and board admission through the simulator and control a production runner stall. Keep runner and hub outside pure rules and use existing sender and admission paths. Split files before the project caps.

No scope forks.
