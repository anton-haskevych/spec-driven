# Opening overseer recovery PRs

## Spec state

The board owns the branches, PRs, waits and completion evidence. Group A retains phases 1 and 2 in order on the same branch. B delivers protected review corrections, C coherent state, D boundary enforcement, E read-only observation, F eligibility, G workspace and launch isolation, H concurrent delivery, I recovery and J removal of remaining bypasses.

Use one independently shippable change per group under the project's normal ready PR, squash and version policy. Honor actual board dependencies when cutting branches and integrate their results before relying on them. Keep working checks and remove replaced paths in each PR. No extra verification phase. A review hold still requires a separate release decision.

For a future authorized named crew, select A through I as ship-alone groups before cutting the branch. Leave J as the sole lane for the final PR. Ordinary per-group execution keeps the same ten increments. A letter alone does not create a separate release. Check the proposed layout against the live plan before starting. Never reopen a frozen layout or request an early release to escape a wait.

Phase 2 uses phase 1 on A. D follows B on shared revision imports. E takes C’s project reader. F combines A’s recovery decision and E’s observations. G and H can proceed independently after F. I combines B’s receipts, G’s launch recovery and H’s delivery proof. J tightens D’s checks across the migrated callers. Where the board requires a merge, verify that the prepared checkout contains the prerequisite even on a reused branch. A held PR keeps those consumers waiting.

## Pre-PR checks

- [ ] gate: pre-pr
- [ ] For A, reuse the phase run of `bun test ./skills/spec/tools/tests/release-contents.git.test.ts` for the delayed handoff and lost reply and the focused `bun test ./skills/spec/tools/tests/release-requested.git.test.ts` case for partial saves. For C, use `bun test ./skills/spec/tools/tests/record-ref.git.test.ts` for origin movement and ref integrity. Both use isolated local origins.
- [ ] Reuse the normal verify result for the same candidate. Check the group's user outcome, removed path and regression evidence against the [architecture](architecture.md). Keep caller tests, simulated providers and live observations distinct.
