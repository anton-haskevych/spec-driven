# Phase 5 · Rotate Claude Code overseers automatically

**Goal:** Connect ordinary Claude Code oversight to the shared decision and confirm pickup in the intended terminal.

**Outcome:** Claude Code opens the next overseer in a named session while workers continue. If a terminal cannot confirm the new session, the crew keeps its work and explains the obstacle.

**Files to touch** (relative to `skills/spec/tools/`, including new modules where needed)

- `runtime/claude/launch.ts`
- `runtime/claude/overseer-launch.ts`
- `runtime/claude/sessions.ts`
- `hooks/context-budget.ts`
- `sessions/usage.ts`
- `launch/terminal.ts`
- `tests/hooks-context-budget.test.ts`
- `tests/sessions-usage.test.ts`
- `tests/launch.test.ts`
- `tests/skill-hook-wiring.test.ts`

## Implementation guidance

Follow [the host contract](../technical.md#5-host-contracts-and-evidence) and [recovery findings](../research/2026-12-21-wave-2-continuation.md#what-can-bring-a-successor-back). Read the last usable Claude root input with cache counts once. Preserve non-overseer warnings. Exercise a resumed skill, large tool output, a missing hook and an active child. This lane owns Claude wiring in repository `skills/spec/SKILL.md` and `hooks/hooks.json` if required.

Use an explicit terminal destination and a named, fresh session in the original main checkout. Pass a scoped invitation, never the transcript as shell text. Verify receiving identity, checkout, role and current instructions. A terminal acknowledgment is insufficient. Test missing terminal context, an ambiguous title, a parked predecessor and a lost reply after launch. Leave the predecessor available until acceptance.

## Deliverables

The tasks are on the board: `phase tick overseer-continuity 5 <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

Respect the existing terminal targeting lesson. Preserve foreground recovery when the detached coordinator has no terminal context. No Codex launcher changes.
