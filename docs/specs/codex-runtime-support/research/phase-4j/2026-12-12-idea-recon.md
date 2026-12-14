# Phase 4j · Idea recon

Two independent read-only Codex reports (recon_calls, recon_tests) at 8819ea94, verified against the source under skills/spec/tools. One wave settled scope and fixtures. No host or test runs in recon.

## Seam

Both 22e7ec7b and 6e621674 idea.md line 3 ask only when unclear. The later lines 28–31 add a card with origin. Both prep modes frame the saved idea before the brief stop. The ordinary file and card instructions already follow this sequence. The private e23bce1e runtime is unchanged at this base. runtime/codex/planning-request.ts:19–30,110–130 → author-review-cycle.ts:45–73 → idea-request.ts:144–229 requires a reply and presents overlap without deciding. planning-entry.ts:70–119 and planning-entry-native.ts:66–87 require two prior turns for promotion. Local planning rejects board projects at runtime/planning.ts:74–100. Public entry.ts:69–74 remains gated.

coordination-request.ts:93,203 → card-source-request.ts:31–79 → paired-cards.ts:78–117 → commands/managed-board.ts:137 → managed-cards.ts:31 only supports import, source and update. An additional mention cannot stand in for an idea.

## Reuse

Preserve active native selection, socket and writer checks, scoped receipts, serializePilotWrite, planning-entry-local.ts:69–119,165–204 and the existing brief stop. cards/plans.ts:82–90 creates card and origin together. Reuse registration checks at card-source-preview.ts:55–79 and paired writer lease. Avoid test reply generation for capture in creation-request.ts:30, review-route-fixture.ts:64 and review-live-cases.ts:59.

## Testing estimate

Run bun test skills/spec/tools/tests/pilot-workspace.git.test.ts -t 'private planning preserves the exact' with file transport only. In idea-promotion-request.ts:15–44 after one native request expect a new HEAD and exact bytes. Current HEAD stays unchanged. planning-prep-cases.ts:149 registers it. planning-package.ts:11–79 records external sockets and removes test drivers. Register new board cases alongside record-plan-changes.git.test.ts:128 using board-command-fixture.ts:22–108 and dropped push acknowledgement. Avoid question-history.ts:11–20 which creates two turns. Test pure ambiguity and duplicate rules separately. Split I/O from policy in idea-request.ts (232 lines). planning-entry.ts (244) and coordination-request.ts (241) have little space. Shrink idea-request-cases.ts (259) by removing synthetic capture.
