# Findings that change the plan

* core/remote-push.ts:31,43 and publish/push.ts:129 disagree about missing, refused and accepted replies. Keep one parser. publish/lane-rejection.ts:4 adds proof across all siblings that a single row cannot supply.
* sync/sender.ts:33 can resend a denial for thirty rounds even if the inner retries stop. Keep queued evidence. core/land-on-ref.ts:49 and sync/sender.ts:38 sleep on exhaustion.
* publish/merge-back.ts:59,72 already has count and ancestry checks. Reuse those and inspect the fresh destination before saving a snapshot. publish/save-send.ts:46 can discard an uncertain attempt when ancestry is absent. Protect rewrites.
* crew/rules/start-fate.ts:19 conflates a request still in flight with an unreadable lookup. Keep both on the original attempt.

## Architecture and code review

Use plain discriminated data for Git and host outcomes. Keep policy in the caller, including the board equality rule, provider identity and atomic lease proof. House rules favor explicit error values. Separate transport interpretation from retry, durable evidence and local checkout obligations. Reuse runner and fake record ports. The runtime guard at tests/runtime-boundaries.test.ts:117 restricts Git imports, while the timer rule in bunfig.toml:34 cannot prove the last pause was useful. Assert that at the caller. tests/sender.test.ts (91 lines) and tests/unsent-changes.test.ts (192) have space. Avoid growing tests/delayed-ticks.test.ts (already over 250).

## Amendments

1. Normalize once, share bounded race handling across the board writers and preserve denial reasons through the sender. Inspect the two document loops in publish/{named-save,publish}.ts:40,70.
2. Use existing guarded actions, launch facts, receipt history and attempt records. Finish only missing obligations after a peer advance.
3. Extend the simulator with independent destination evidence, then exercise the production callers and both host paths.

## Defaults applied

Keep the existing attempt budgets, queue format and supervised sender cadence. Preserve the current actor and hold checks.

## Forks for you

None identified.
