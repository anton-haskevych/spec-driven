---
---

# Phase 6 — Cut repeated status and startup work

**Goal:** Status, planning and lookups do less redundant work without showing stale results.

**Outcome:** Status, planning and lookups do less redundant work without showing stale results. Medium effort and moderate risk on large projects.

**Files to touch:**
- `skills/spec/tools/commands/managed-status.ts`
- `skills/spec/tools/runtime/codex/managed.ts`
- `skills/spec/tools/board/load.ts`
- `skills/spec/tools/board/local-work.ts`
- `skills/spec/tools/claims/held.ts`
- `skills/spec/tools/workspaces/scan.ts`
- `skills/spec/tools/core/spec-folders.ts`
- `skills/spec/tools/graph/nodes.ts`
- `skills/spec/tools/mainline/load.ts`
- `skills/spec/tools/commands/ready.ts`
- `skills/spec/tools/core/git.ts`
- `skills/spec/tools/core/run.ts`
- `skills/spec/tools/runtime/planning.ts`
- `skills/spec/tools/runtime/codex/ordinary-work.ts`
- `skills/spec/tools/runtime/codex/planning-entry-local.ts`
- `skills/spec/tools/publish/managed-sync.ts`
- `skills/spec/tools/record/document.ts`
- `skills/spec/tools/sessions/transcript.ts`
- `skills/spec/tools/tests/board-local-work.git.test.ts`
- `skills/spec/tools/tests/managed-status.test.ts`
- `skills/spec/tools/tests/spec-folders.test.ts`
- `skills/spec/tools/tests/run.test.ts`
- `skills/spec/tools/tests/sessions-transcript.test.ts`

## Implementation guidance

Follow the [baseline table](../research/2026-12-18-wave-2-recovery-boundaries.md#faster-commands-zero-extra-setup). Prioritize avoided network calls and repeated processes over syntax cleanup. Test the ordinary published status output and both board reader paths. Limit reuse to one consistent observation. Preserve explicit revalidation before effects.

Count child invocations using existing runners. Measure a named hit, miss and large status read against the same pinned data, with the same Bun, Git and hardware. Keep raw counts, sample size, median and range. Keep the existing parser where a built-in changes behavior. Put setup and cleanup outside timing.

Read the [brief](../product-brief.md), [incident evidence](../research/2026-12-18-wave-1-crew-evidence.md) and [fixture map](../research/2026-12-18-craft-reuse.md). Use the current code and the [technical contract](../technical.md) to verify the relevant behavior. Work one board task at a time with a failing case, the smallest change and the project’s per-commit checks.

## Deliverables

The tasks are on the board: `phase tick fast-reliable-crews 6 <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

Keep checkout identity checks at each original call site. No cross-command ownership cache, replacement package manager or hard-coded timing threshold. This group also owns contributor checks after the simplifications.
