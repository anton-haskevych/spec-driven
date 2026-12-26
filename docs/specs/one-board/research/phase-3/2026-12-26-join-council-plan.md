# Phase 3 persona council on the plan (2026-12-26)

Scope covers obligation preservation across the record, published files and interrupted writes.
- Migration reviewer checked domain invariants, readable code and readiness tests.
- Distributed systems reviewer checked races, Git boundaries and duplicated checks.
- Principal architect traced the full flow for layering, maintenance, launch and reporting.

Inputs were the adjacent recon and preflight, phase 3 and technical.md. Opinions only.

## Verdicts

| Question | Migration | Distributed systems | Architecture |
|---|---|---|---|
| Creation | Share pure planning | Retry on both refs | Separate drafts |
| File protection | Preserve effective order | Recheck holders | Verify winner |
| Exports | Cover unpublished interval | Cover rejected banner | Protect across clones |

## Adopted

| Change | Evidence |
|---|---|
| Move newSpecPlan out of commands/join.ts:113. Leave selection to callers. | All three. commands/plan.ts:82 uses local HEAD. Require actual source progress for banner recovery. |
| Compare real obligations and preserve implicit waits across out-of-order ticks. | Migration. ready/ready-set.ts:35–43 distinguishes open predecessors from direct edges. |
| Recheck confirmed plan, unique source and holders on retries. Report only winning ticks. | All three. commands/join.ts:73,141 and commands/join-tidy.ts:31–43 capture preview facts. core/land-on-ref.ts:42 supports async checks. |
| Use literal root paths for local and pushed changes, including differently named branches. | Distributed systems. plan/tidy-holders.ts:61 filters on branch name. |
| Persist export intent in the deletion commit and restored file. Test both sides. | All three. commands/record-export.ts:44–49 leaves a window when no banner landed. |
| Schedule after a successful guarded change and consume a bounded confirmed report transactionally. | Architecture. commands/crew/arriving-worker.ts:109–115 can still refuse. record/confirmed.ts:52–68 skips individual events on initial read. |

## Not adopted, and why

- Walking deletion history on every new candidate would require complete history even in a shallow clone. Use an explicit marker for new unjoins. Existing frozen plans remain protected by plan/read-plans.ts:53–55.
- No persistent migration queue. The two confirmed tips determine remaining work, independently of notice delivery.
