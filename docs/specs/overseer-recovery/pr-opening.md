# Opening overseer recovery PRs

## Spec state

The board owns the branches, PRs, waits and completion evidence. Group A retains phases 1 and 2 in order on the same branch. B delivers protected review corrections, C coherent state, D boundary enforcement, E read-only observation, F eligibility, G workspace and launch isolation, H concurrent delivery, I recovery and J removal of remaining bypasses.

Use one independently shippable change per group under the project's normal ready PR, squash and version policy. Honor actual board dependencies when cutting branches and integrate their results before relying on them. Keep working checks and remove replaced paths in each PR. No extra verification phase. A review hold still requires a separate release decision.

## Pre-PR checks

- [ ] gate: pre-pr
- [ ] For A, reuse the phase run of `bun test ./skills/spec/tools/tests/release-contents.git.test.ts` for the delayed handoff and lost reply. For C, use `bun test ./skills/spec/tools/tests/record-ref.git.test.ts` for origin movement and ref integrity. Both use isolated local origins.
- [ ] Reuse the normal verify result for the same candidate. Check the group's user outcome, removed path and regression evidence against the [architecture](architecture.md). Keep caller tests, simulated providers and live observations distinct.
