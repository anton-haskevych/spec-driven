---
---

# Phase 7 — Shorten the agent's commands on both hosts

**Goal:** Teammates can use the installed plugin without copying paths, tracking versions or configuring their shell.

**Outcome:** Teammates can use the installed plugin without copying paths, tracking versions or configuring their shell. Small to medium effort and moderate packaging risk.

**Files to touch:**
- `skills/spec/tools/codex.ts`
- `skills/spec/tools/spec.ts`
- `skills/spec/tools/runtime/codex/invocation.ts`
- `skills/spec/tools/runtime/codex/candidate.ts`
- `skills/spec/tools/tests/codex-packaged-entry.git.test.ts`
- `skills/spec/tools/tests/packaged-imports.test.ts`
- `skills/spec/tools/tests/delivery-scripts.test.ts`
- `skills/spec/SKILL.md`
- `skills/spec/native-entry.md`
- `skills/spec/capabilities.md`
- `bin/spec` (only where supported)
- `skills/spec/tools/commands/crew/tick.ts`
- `skills/spec/tools/crew/stale-tools.ts`
- `skills/spec/tools/tests/crew-stale-tools.test.ts`
- `skills/spec/oversee-crew.md`

## Implementation guidance

Remove the instruction to switch to the newest cached dispatcher from tick and the guide. Remove the obsolete path assertion and any unused lookup. Run a retained named tick and its next command after installing a newer neighbor and again after rollback. Verify the actual host and selected revision or a clear unavailable result. Preserve A and C’s handoff and controller changes when refreshing.

Use [command resolution](../technical.md#command-resolution). Distinguish a normal skill request from a later command inside an active request. Parse words as arguments, not shell text. Delegate to the current host's existing handler. Never invoke Claude for Codex discovery or redirect a Codex worker through the legacy dispatcher.

Probe actual host discovery before promising a bare executable. If necessary ship a short package-relative call with no personal paths. Test a space in the installation path, missing launcher, wrong version, conflicting unrelated executable, wrong scope and missing hooks. Record which combinations ran in real installations versus simulation.

Read the [brief](../product-brief.md), [incident evidence](../research/2026-12-18-wave-1-crew-evidence.md) and [fixture map](../research/2026-12-18-craft-reuse.md). Use the current code and the [technical contract](../technical.md) to verify the relevant behavior. Work one board task at a time with a failing case, the smallest change and the project’s per-commit checks.

## Deliverables

The tasks are on the board: `phase tick fast-reliable-crews 7 <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

Do not create an updater. A versioned helper belongs to the selected installation. Preserve explicit checks at real trust boundaries. Keep host-specific syntax in the entry guide.
