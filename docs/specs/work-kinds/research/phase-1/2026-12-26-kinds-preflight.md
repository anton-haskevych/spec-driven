# Findings that change the plan

* commands/plan.ts:82 → plan/apply.ts:43 injects code before the record decoder. Check the raw draft first. plan/revision/changes.ts:22 shares add with queued edits, so distinguish new commands from old payloads.
* plan/join.ts:67 and :119 import task ticks and deployment independently. Filter copies before either, keeping history at :72 and the copy callback at :80.
* plan/ops/change.ts:84 compares top-level fields. A removed why key needs a nested null at :112. Test the stored result.
* plan/revision/preview.ts:32 sends file plans through join too. Its :59 validation and plan/ops/change.ts:48 need common final-plan rules. plan/revision/transfer.ts:108 rewrites references after each batch.

## Caller trace and ownership

File reads at core/spec-state.ts:85 and board reads at plan/docs/phase-doc.ts:79 → plan/state-source.ts:112 need the same lenient value rule. First test reads setup and a future kind through both. Today setup is discarded. Keep pure values in core per tests/runtime-boundaries.test.ts:157. Keep phaseNeeds (:41 in ready/ready-set.ts) and needsOf (:75) distinct for direct and open predecessors, sharing eligible predecessors with linearReasons (:36). board/rank.ts:34 and ready/release-graph.ts:95 already delegate.

## Amendments

1. Carry kind, reasons and gates through projections, splits and history. Refuse missing kinds at creation, leave legacy reads intact.
2. Compare evidence requirements by task identity on edit and replay. plan/ops/tick.ts:46 only rejects one direction. Extend plan/docs/release-checks.ts:13 per spec at both save boundaries. Reuse fake record and a pinned old reader to check recovery.
3. Preserve pending approvals upstream for design, keeping plan/revision/approvals.ts:31 downstream for release. Resolve final waits with core/phase-ref and warn about legacy edges. Test removals and redirects separately.
4. Use small sibling modules for graph checks and conversions. Largest touched decoder is 172 lines. Reuse plan-state-source, plan-join, delayed-ticks and revision fixtures. ast-grep outline unavailable, inspected exports with ripgrep.

## Defaults applied

Preserve the ordering of legacy unclassified phases. Reject ambiguous evidence moves. No open forks.
