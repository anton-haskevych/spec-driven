# Phase 4e · Exact idea readback · 2026-12-12

Rank 29, group I. Private base e9e2e62e, phase 4a accepted. One wave of independent read-only Codex explorers, card_recon and caller_recon. Both returned. No tests during recon. Verified the 11 original receipts, parent db6e9481 of e4d12c3a and all four original notes. Reuse their review of the unchanged promotion and archive. The earlier file limits are retired. Paths relative to skills/spec/tools.

## Seam

- commands/card/import.ts:16–21 and commands/managed-cards.ts:121–144 use backlog/items.ts:32–48 and cards/backlog-card.ts:13–32. cards/source-doc.ts:36 trims again at core/read-fields.ts:28. commands/card.ts:28–39 and commands/card/list.ts:15–23 reach cards/read.ts:21–36 through cards/list.ts:15–24. Cover lines also use this projection.
- cards/intents.ts:35,58–69, cards/plans.ts:118 and runtime/codex/{card-source-preview,paired-cards}.ts:44 rely on normalization for input checks and source matching. Keep actor verification exact. No overlap with 2h's phase edits or record replay.
- Private runtime/codex/planning-request.ts:104–135 calls author-review-cycle.ts:45–73. idea-request.ts:148–230 produces the receipt consumed by planning-entry.ts:70–96 in e4d12c3a. Its tests/idea-promotion-fixture.ts:17–35 manufactures that receipt. Public entry.ts:65–67 stays gated.

## Reuse

Use tests/managed-cards.test.ts:46–87 with fakeCheckout for import, JSON readback and retry. Use tests/planning-live-cases.ts:86–141 for the real packaged CLI with a fixture daemon and two recording sockets. tests/planning-prep-cases.ts:134 feeds pilot-workspace.git.test.ts:80. Register all four exported cases there and exercise that collection separately in the allowed harness.

## Testing estimate

First red after recovery, bun run test:fast ./skills/spec/tools/tests/managed-cards.test.ts. Expect the list origin to lose indentation and trailing newlines after successful import. Compare raw file bytes, since tests/git-repo.ts:59–62 trims output. Also check a final CR before capture's LF at planning-entry-local.ts:73. Use disposable short socket paths and push-free repository pairs. Avoid the mixed workspace suite and its setup push. No filter changes. Keep new cases separate from the oversized planning-live-cases.ts (277) and pilot-workspace.git.test.ts (444). No new I/O layer.
