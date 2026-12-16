# PR Opening — Fast Tests

## Spec state

Group A shipped phases 1–3 in [PR #48](https://github.com/anton-haskevych/spec-driven/pull/48), squash `af987bd`. Its guard, contract tests and record dependency injection are the starting point. The original 443s timing belongs to November. See the [December audit](research/2026-12-14-test-costs.md) for the revised targets.

[PR #85](https://github.com/anton-haskevych/spec-driven/pull/85) combined B and C in squash `7e600f84` on December 15. The merge preceded CI completion. The checks below are a fresh checklist for the next PR. [Phase 9](in-flight/phase-9.md) owns remaining acceptance.

## Pre-PR checks

Apply these checks to each new group. Keep results scoped to its revision. Reopen the checklist for the next group and preserve the previous result below.

- [ ] gate: pre-pr
- [ ] `bun run test:fast` passes with the Git tripwire armed. The covering real-Git tests pass and the comprehensive run includes them.
- [ ] The trusted-base comparison blocks new unapproved sites and stale entries. The regenerated checklist preserves decisions. Changed-source scanning agrees with full scanning for the affected cases.
- [ ] Removed cases map to surviving protection or an obsolete requirement. Replacement tests detect the representative defect, and normal invocations preserve state on rejection.
- [ ] Record before/after timings, slowest files, failure and skip counts, setup costs and coverage changes. Explain deviations from the reference environment.
- [ ] For B, show measured pilot savings and the outcome of the two-row recovery investigation. For C, verify remaining real boundaries and local isolation. No target is met by skipping or relocating work.

## Group results

The [local handoff](research/2026-12-14-local-handoff.md) records the pilots, top ten fast files, fault probes and intermediate B and C snapshots. The combined 2.92.0 tree passed 5,061 fast tests in 115.54 s, with zero skips and the Git tripwire armed. No matching completed local full run exists. There is no independent B pre-PR pass.

| Main revision | Unfiltered Bun result | Test time | Job time | Locked / advisory |
| --- | --- | ---: | ---: | ---: |
| [#85 · 7e600f84](https://github.com/anton-haskevych/spec-driven/actions/runs/49499393696/job/152385691040) | 6,432 passed, 1 skipped, 0 failed | 6,462.65 s | 6,485 s | 2,273 / 402 |
| [#87 · 79dd5cb4](https://github.com/anton-haskevych/spec-driven/actions/runs/49514885518/job/152438824953) | 6,380 passed, 1 skipped, 0 failed | 4,678.58 s | 4,691 s | 2,165 / 392 |

Both `spec-tools` jobs passed the cost check and `bun check`. The only skip in each plain `bun test` was the fast-only Git tripwire self-test. The original two-row failure and all three locally timed-out recovery cases passed on both revisions. Job time includes setup and types. The two runs covered different code and test inventories after #86 and #87. Their difference cannot be attributed to #85 alone.

## Hosted acceptance

**Open.** The targets remain ≤1.44 s locally for `bun run test:fast` and ≤58 s for unfiltered CI `bun test`. Collect a matched local full comparison without concurrent suites. For the next change retain the actual hosted result and compare coverage, failures, setup and teardown on that revision. See [the next measurement](in-flight/phase-9.md#pick-up-from-here).
