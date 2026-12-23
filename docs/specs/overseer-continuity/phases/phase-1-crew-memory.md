# Phase 1 · Preserve instructions across handoffs

**Goal:** Give an ordinary named or board-wide takeover a fresh briefing that preserves Anton’s original intent.

**Outcome:** A successor can recover the current mission and an early correction even when the old chat is unavailable. Private notes use local disk space, and missing context is flagged.

**Files to touch** (relative to `skills/spec/tools/`, including new modules where needed)

- `crew/overseer-history.ts`
- `crew/overseer-instructions.ts`
- `crew/run-state.ts`
- `commands/crew/transfer-context.ts`
- `commands/crew/overseer.ts`
- `runtime/claude/controller-history.ts`
- `runtime/codex/controller-history.ts`
- `tests/crew-overseer-command.test.ts`
- `tests/crew-run-store.test.ts`
- `tests/crew-overseer-instructions.test.ts`

## Implementation guidance

Start with the [observed clipping and origin failures](../research/2026-12-21-wave-1-crew-lifecycle.md#what-a-successor-actually-learns). Use [the private record contract](../technical.md#1-capture-and-brief) on real ordinary entry, decision and takeover paths. A model can decide relevance, but original wording, order and pending input must survive a crash before it writes a summary. Keep exact text out of shared artifacts.

Adopt an existing run on its next verified owner action. Keep board-wide and named scope separate even in one checkout. Preserve applicable words through two takeovers and distinguish a new crew with the same name. Recover authoritative work from current sources. Keep the existing history fallback for older runs and disclose gaps.

## Deliverables

The tasks are on the board: `phase tick overseer-continuity 1 <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

Read the [storage and reader findings](../research/2026-12-21-wave-2-continuation.md#continuity-records-and-readers). Check strict discovery and writer compatibility. A peer request embedded in a user-role item cannot change the overseer's job.
