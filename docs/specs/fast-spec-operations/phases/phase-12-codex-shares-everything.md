# Phase 12 — Codex uses the shared features

**Goal:** Codex keeps only its adapter and entry. Every feature it shares with Claude exists once.

**Outcome:** a bug gets fixed once for both tools, and Codex behaves the same as Claude. Medium risk, spread over small releases.

**Files to touch** (under `skills/spec/tools/` unless noted):
- `codex.ts`, `runtime/codex/*`
- `skills/spec/native-entry.md`, `capabilities.md`

## Implementation guidance

**Read first:** `research/phase-12/2026-12-23-12.1-recon.md` (the list) and `2026-12-23-12.1-council-plan.md` (what goes, stays and in which order). The features are not separate copies. They are one second dispatcher, so tasks 12.2 to 12.4 are one switch of `codex.ts` to `runForSession` with the deletions after it.

After phases 1, 2, 8 and 9 look at what is left in `runtime/codex/`. Sort it into adapter (transport, decoding, start, steer, proof of stopping), entry (identity, scope) and copies of shared features. Only copies are this phase's work.

One feature per release: move Codex to the shared command, run it once in a real Codex session, delete the copy. Start with the one that caused the most fixes lately.

`CallerContext` (what phase 2 left of the bound host) is passed openly here instead of being looked up.

Then cut `native-entry.md`. Most of it explains differences that are gone.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

- Each task may be its own release. Split the phase when the list from its first task shows more than fits.
- Codex skips changed hooks until they are trusted again. Batch hook changes.
