# Phase 2 recon, 2026-12-28

One read-only wave covered scheduling and delivery from 09f612dfb. Paths start under skills/spec/tools.

## The seam

- plan/pr-sync.ts:181–206 removes the cut and omits the head on lane copies. commands/crew/crew-board.ts:98–136 checks completion before commands/crew/delivery.ts:28–75 filters assigned and unfinished phases. crew/release-check.ts:46–69 can then advise clearing the wait.
- commands/crew/cloud-moves.ts:13–29 and start-check.ts:143–170 share tick-selection.ts:62–129. crew/pick.ts:43–50 collapses groups without a cut. cloud-steps.ts:43–61 prepares a reused lane without sources. crew/prepare-cloud-branch.ts:35–56 skips base checks then.
- commands/crew/continue.ts:39–49,141–179 recovers exclusions and verifies a new branch. plan/lane-delivery.ts:54–74 instead tests any open task, so crew/deliver-lane.ts:27–29 can deliver separately after the final tick. plan/delivery-history.ts:35–48 credits absent membership. Both plan/ops/continue-branch.ts:15–40 and crew/completion.ts:55–69 inherit that answer.

## Reuse

Keep requested releases first. Reuse the published record tip, previous cut lookup, unfinishedGroups, mergeProofs, existing atomic continuation and crew/rules/heard.ts:43–57. commands/crew/tick-crew.ts:143–165 only filters questions and quiet findings on output. tests/release-crew.ts:78–117 intercepts both runners but flushes the sender.

## Testing estimate

Extend tests/release-credit.test.ts:181–193 with Board.open(20, false), exact merge time and a later outside commit. Expect B undelivered and reset after continuation. Run bun test ./skills/spec/tools/tests/release-credit.test.ts. Use tests/crew-in-hub.ts:54–75 for actual passes. tests/release-world.ts:14–26 assumes an active cut. Reuse the controlled sender in tests/release-contents.git.test.ts:91–137 with a deterministic later timestamp. Capture agent actions separately.

crew-board, tick-crew, release-contents.git.test and release-credit.test have 248, 244, 248 and 237 lines. Keep new decisions separate from Git and the pass coordinator. Avoid a new coordinator or remote reads per group.
