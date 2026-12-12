# PR opening — Faster execution context

## Spec state

Group A covers phases 1–3 on `feat/faster-execute-context-282` for 2.82.0. The release builds on 2.81.0 (#73). It keeps the bundled Explore Waves introduced in #72. The earlier separate explorer and inline routes in the [phase 3 walkthrough](research/phase-3/2026-12-11-first-test-walkthrough.md) describe the development branch. The release checks the bundled route in `skill-startup.test.ts`.

## Pre-PR checks

- [x] gate: pre-pr
- [x] Run `bun run test:fast` with the Git tripwire enabled. Run focused context, handoff and skill-wiring tests. Verify the spec with doctor and inspect its graph and ready set.
- [x] Compare direct execute and confirmed resume with the same phase in a disposable checkout. Check the Stage A halt, a changed phase choice, missing and clipped inputs, nested rules and a fresh checkout. Preserve Claude and Codex entry restrictions. Label fixture-only and unavailable host evidence.
- [x] Exercise a first-test proposal that changes after review and a task phase with no code. Record what was measured and disclose any regressions.

The local release suite passed 3,221 tests with one fast-only skip. The fast suite passed 2,552 tests including that Git tripwire. Both type checks passed. The [startup walkthrough](research/phase-2/2026-12-11-loading-walkthrough.md) and phase 3 examples used disposable projects. Fresh installed host comparisons, managed operations and matched timing remain pending.

## Measurement plan

Use the actual candidate revision for each run. Capture the proposed and confirmed phase, effective source, reads, stops and first assertion from the trace. Include an interrupted or truncated result. Where a real host or managed operation is unavailable, record that check as pending and identify any fixture used instead. Instruction tests alone cannot demonstrate the order of actions.

Compare fresh runs on equivalent checkouts with the same model, settings, target and test environment. Measure from direct execute or the separate resume confirmation to the first assertion failure that demonstrates the requested change. Exclude the user's decision time. Mark unrelated launch retries, setup failures and missing tests separately.

Count repeat reads of complete unchanged material and rounds spent retrieving already-known gaps. Check for missed requirements, shortcuts around approvals, extra rework and total completion time. Use existing traces. A faster wrong test is a regression. Report observed differences without promising a fixed number of seconds.
