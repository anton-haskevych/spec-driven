---
---

# Phase 8 — Catch repeat mistakes while editing

**Goal:** Contributors get a specific fix when they repeat a known mistake, with no extra work in customer projects.

**Outcome:** Contributors get a specific fix when they repeat a known mistake, with no extra work in customer projects. Medium effort and moderate risk from false positives.

**Files to touch:**
- `skills/spec/tools/tests/contributor-checks.ts`
- `skills/spec/tools/tests/contributor-checks.test.ts`
- `skills/spec/tools/tests/workspaces-changes.test.ts`
- `skills/spec/tools/tests/real-git/scan.ts`
- `skills/spec/tools/tests/real-git/scan.test.ts`
- `skills/spec/tools/tests/contributor-hooks.test.ts`
- `.codex/hooks.json` and `.claude/settings.json`
- `skills/spec/tools/sessions/session-doc.ts` and `skills/spec/tools/trees/managed-effects.ts`
- Checkout readers in `skills/spec/tools/runtime/codex/` (card-source-read, managed-review-result-git, paired-page, peer-selection-proof and phase-pickup)
- `scripts/contributor-checks.ts`
- `.github/workflows/plugin-metadata.yml`

## Implementation guidance

Use [contributor checks](../technical.md#contributor-checks). Reuse the test parser and normal fast gate. Never import development libraries into the distributed runtime. Treat editor feedback as advisory and make deterministic checks independent of host trust. Verify both a real violation and a valid near miss per rule.

Profile before changing early hook imports. Preserve moved files, nested directories, unregistered edit recording, cleanup and stop handling. Extend the existing import tests for cycles and lazy dependencies. Check archival target and candidate independently. Preserve the fast suite's Git exclusion.

Read the [brief](../product-brief.md), [incident evidence](../research/2026-12-18-wave-1-crew-evidence.md) and [fixture map](../research/2026-12-18-craft-reuse.md). Use the current code and the [technical contract](../technical.md) to verify the relevant behavior. Work one board task at a time with a failing case, the smallest change and the project’s per-commit checks.

## Deliverables

The tasks are on the board: `phase tick fast-reliable-crews 8 <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

The [measurements](../research/phase-8/2026-12-18-8.5-measurements.md) cover project commands and unchanged packaged hooks. Existing boundary tests exercise the updated scanner. Keep project checks in the development checkout so unregistered edits can receive feedback without changing customer behavior.

This is contributor feedback plus tooling improvements in the performance group. No recurring ledger candidate required a separate enforcement PR. Do not enforce style by text search or use a user's local hooks as a dependency.
