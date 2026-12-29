# Opening the overseer recovery PR

## Spec state

One ready PR for group A. Phase 1 establishes the recovery behavior and phase 2 uses it earlier in the same workflow. Both touch the continuation guidance and its tests. Keep them in order on the same branch. Neither waits for a merge or deployment. Use the project's version bump in the shipping PR.

## Pre-PR checks

- [ ] gate: pre-pr
- [ ] Reuse the phase run of `bun test ./skills/spec/tools/tests/release-contents.git.test.ts` on the same candidate. Check the delayed handoff and lost reply against a disposable origin. The routine gate omits real Git cases.
