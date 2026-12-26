# Live release preflight, 2026-12-26

## Findings that change the plan

At 93c3d22c, paths below start at skills/spec/tools.

- plan/delivery-history.ts:35-48 accepts bare tasks for shipping. plan/merge-proof.ts:74-82 skips a ticked producer with only a deploy waiter. Extend discovery and consume verified phase merges separately from shipping.
- plan/state-source.ts:42-62 omits broken phases on reads. Use readWritablePlan, check all ticks directly and reject incomplete coverage. plan/docs/phase-doc.ts:12-26 has no per-task check marker. Preserve gates and separate unproven checks through revision.
- pr/gh.ts:59 and pr/gh-records.ts:67 drop information and cap results. Keep existing callers, add a strict asynchronous reader. playbook/settings.ts:187 rejects manual paths and the file is 250 lines. Split before extending it.
- commands/finish.ts:85 sends an explicit field edit. close/plan-facts.ts:39 and graph/nodes.ts:105 finish before release. Separate inferred publication from user edits and build readiness.

## Caller and ownership

sync/keep-current.ts:148 runs settlement after refresh, outside the round lease. plan/record-seen-prs.ts:24-40 writes observations through guard and optimistic replay. record/write.ts:45-65 replans on each tip. Keep network evidence at the adapter, time and ancestry as inputs to pure decisions (tests/runtime-boundaries.test.ts:114), scheduling in sync, and membership and release invariants on the plan. Reuse the hub for shared observations. A gate proves one contribution, while a human can confirm the whole current phase.

## Amendments and defaults

1. First test a failed workflow and a later success on a proven descendant. Today no such decision exists. Reject incomplete pages and unknown results.
2. Separate policy from settled SHA evidence. Rotate ten commits and guard duplicate sessions. Exercise retries with fake record and runner ports.
3. Recheck current plan, pending edits, policy and status on publication. Use the next per-spec layout with handoff protection. Leave file behavior intact.

No product forks.
