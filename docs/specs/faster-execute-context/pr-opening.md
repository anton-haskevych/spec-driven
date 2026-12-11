# PR opening — Faster execution context

## Spec state

One proposed PR, group A. Use the branch derived by project placement. Phase 2 consumes phase 1. Phase 3 shares execution guidance with phase 2 and lands after it. Keep the Codex port on its own branches. No PR has been opened for this draft.

## Pre-PR checks

- [ ] gate: pre-pr
- [ ] Run `bun run test:fast` with the Git tripwire enabled. Run focused context, handoff and skill-wiring tests. Verify the spec with doctor and inspect its graph and ready set.
- [ ] Compare direct execute and confirmed resume with the same phase in a disposable checkout. Check the Stage A halt, a changed phase choice, missing and clipped inputs, nested rules and a fresh checkout. Preserve Claude and Codex entry restrictions. Label fixture-only and unavailable host evidence.
- [ ] Exercise a first-test proposal that changes after review and a task phase with no code. Record what was measured and disclose any regressions.

## Measurement plan

Use the actual candidate revision for each run. Capture the proposed and confirmed phase, effective source, reads, stops and first assertion from the trace. Include an interrupted or truncated result. Where a real host or managed operation is unavailable, record that check as pending and identify any fixture used instead. Instruction tests alone cannot demonstrate the order of actions.

Compare fresh runs on equivalent checkouts with the same model, settings, target and test environment. Measure from direct execute or the separate resume confirmation to the first assertion failure that demonstrates the requested change. Exclude the user's decision time. Mark unrelated launch retries, setup failures and missing tests separately.

Count repeat reads of complete unchanged material and rounds spent retrieving already-known gaps. Check for missed requirements, shortcuts around approvals, extra rework and total completion time. Use existing traces. A faster wrong test is a regression. Report observed differences without promising a fixed number of seconds.
