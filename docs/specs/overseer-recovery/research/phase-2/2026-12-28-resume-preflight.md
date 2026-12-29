# Phase 2 preflight, 2026-12-28

## Findings that change the plan

- tests/release-credit.test.ts:65–96 supplies exact time to proof reads, but plan/pr-sync.ts:44,205–206 retains only a day and omits the lane head. Time alone cannot separate two commits that day. Recover the matching PR head and test containment. Unknown cannot prove shipment or justify a new branch.
- crew/pick.ts:43–50,93–118 tests lane occupancy before selection. A held shared worker otherwise prevents independent work. Preserve other per-group conflicts.
- commands/crew/tick-crew.ts:151–165 hashes all lines, but prints ordinary advice every time. Use the existing first-heard path.
- tests/release-contents.git.test.ts:66,105 uses a fixed PR time and the current clock. Make the late evidence deterministic. tests/release-repo.ts:91–109 clears temporary claims in finally, so check while held.

## Engineering principles against resume

Keep Git in the reader. plan/delivery-history.ts:35–48 owns credit, plan/ops/continue-branch.ts:15–40 owns unfinished groups and the transition. Keep previous layout evidence below commands, as tests/runtime-boundaries.test.ts:136–144 requires. No import guard can observe a bad credit decision. Test observable effects. Avoid recreating an active layout for a branch that no longer exists. Keep the agent responsible for foreground continuation.

## Amendments

1. Start with the missing membership regression and contrast contained, unknown and bare evidence. Apply the same decision to settlement and the atomic planner, including mixed evidence.
2. Share a scoped previous-delivery observation across commands/crew/crew-board.ts:118–134, tick-selection.ts:62–129, start-check.ts:143–170, cloud-steps.ts:43–61 and plan/lane-delivery.ts:54–74. Suppress only affected conflicting advice. Respect release ownership.
3. Run actual free-slot passes, watch placements and an independent lane, and observe a fresh agent separately. Reuse tests/crew-in-hub.ts:54–75 and separate any additional Git fixture logic from the 248-line entry.

## Defaults applied

Use local record history for prediction and the existing foreground continuation for remote verification.

## Forks for you

None.
