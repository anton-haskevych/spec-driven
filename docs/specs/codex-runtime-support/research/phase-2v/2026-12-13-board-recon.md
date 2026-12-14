# Phase 2v recon · 2026-12-13

Rank 48 O at 2d9567c1. Independent read-only explorers plan_recon and status_recon. Paths below start in skills/spec/tools.

## Seam and reuse

- runtime/codex/coordination-request.ts:61–82,188–234 dispatches edits, structural batches and join to board-invocation.ts:45–91,124–215. The selection matches a generic update even when the operation has many arguments. Reuse the selected text predicate, one-use consume(opening), paired-plan.ts:147–225 and board-end.ts:89–165 for exact changes and a qualified registration. runtime/claude/active-plan.ts:65–79,150–194 keeps separate native evidence and independent authority.
- runtime/codex/plan-apply.ts:149–233 has a separate entry, draft pins, temporary registration and exclusive stub. plan-attempt.ts:58–103 records exact children before sending. join-maintenance.ts:70–133 and join-tree.ts:121–166 bind explicit options but ask again.
- runtime/codex/observe.ts:34–58 verifies the checkout and thread. commands/observe.ts:58–99 checks the portfolio before observe-spec.ts:33–58 resolves the target. core/spec-folders.ts:63–73 handles duplicates. Record read errors and authoritative joined plans must remain protected.

## Testing estimate

Register a phase task batch through runCoordinationRequest in tests/record-plan-changes.git.test.ts:129. Reuse board-command-fixture.ts:22–108 and assert board-ended, exact attributed v2, order, stamp deletion and no resend. Expect a block on the full request. Use runCodexObservation with a frozen sibling in tests/record-readers.git.test.ts:173. Expect a frozen-plan error. Filter Bun Git tests by case. Avoid host-dependent suites. No installed evidence.

Keep pure request matching outside I/O. coordination-request.ts has 241 lines, plan-apply.ts 234 and paired-plan.ts 229. Avoid expanding board-end.ts (260). No tests during recon.
