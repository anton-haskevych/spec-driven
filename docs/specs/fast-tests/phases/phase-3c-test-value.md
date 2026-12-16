---
needs: [3b]
pr: B
---

# Phase 3c — Retire obsolete tests and protect live behavior

**Goal:** Delete redundant protection and identify product complexity before investing in faster replicas.

**Outcome:** An agent can tell which behavior each expensive case protects. A mistaken deletion could hide a lost launch or duplicate send.

**Files to touch:**
- `tests/numbered-{menu-cases,approval-child,approval.test,recovery-child,recovery-cases}.ts` and `tests/selected-launch-{cases,fixture}.ts`
- `launch/numbered-approval.ts`, `launch/numbered-pair-recovery.ts`, `launch/selected-attempt.ts` and `runtime/codex/interactive-controller-run.ts`
- `tests/installed-file-proof.ts`, `tests/crew-packaged-cycle.ts` and the corresponding ordinary callers

## Implementation guidance

Start with the real failure in [PR #83](../research/2026-12-14-test-costs.md). The second receiver remained pending. Determine whether the fault was in the fixture ordering or the product. Distinguish missing delivery evidence, an unfinished wait and an invalidated reservation. Exercise the lost reply with explicit events. Verify two distinct starts, no duplicate send on reconciliation, safe handling of uncertainty and eventual correct progress when proof arrives.

Compare the test-only numbered pair sequence with the active selection path. Trace imports, command dispatch, hooks and existing stored approvals before retiring code. Check the staged handoff driver against complete handoff and the trial crew against ordinary delivery. A private route can still protect an important compatibility case.

## Deliverables

- [x] Triage the first high-cost groups in the checklist using delete/combine, simplify production, rewrite setup or keep. Record a concrete regression and surviving caller for each decision.
- [x] Reproduce or isolate the second-receiver failure. Retain a deterministic regression through the supported path and resolve the observed discrepancy without retries that hide it.
- [x] Transfer distinct stale-target, altered-approval, occupied-tree and restart coverage before retiring redundant double-approval cases. Preserve required outstanding-request readers. Remove unreachable helpers after checking all callers.
- [x] Demonstrate a real deletion or consolidation, its protected behavior and measured effect. Route necessary product simplifications to 3f and oversized workflow cases to 3g. Prune the lock.

## Delivery

[PR #85](https://github.com/anton-haskevych/spec-driven/pull/85) · The receiver waits for observable proof and preserves both reservations on early reconciliation. The retired pair flow had only test callers. The lost-reply case passed on both hosted revisions. See [measurements](../research/2026-12-14-local-handoff.md) and [hosted results](../pr-opening.md#group-results).

## Phase-local notes

Do not make a complete audit of every finding a prerequisite for 3d. Repeat the value decision in every subsequent batch.

Follow the [batch checks](../technical.md#6-batch-checks). Paths above start at `skills/spec/tools/` unless marked as repo paths.
