# Phase 5 · Claude Code moves by itself

**Goal:** A Claude overseer moves its crew at 650K tokens, and nobody ends up talking to the old chat.

**Outcome:** you start a crew in Claude Code once and it keeps going through as many chats as it needs. The new chat opens in a tab. Low risk.

**Files to touch** (under `skills/spec/tools/`)

- `crew/rules/rotation-due.ts` (new), `hooks/after-step.ts`, `hooks/context-budget.ts`, `sessions/usage.ts`
- the prompt hook `fast-spec-operations` phase 9 added, `hooks/hooks.json` (`SessionStart` with `compact`)
- `runtime/overseer-chat.ts` (`size`, `show`), `launch/terminal.ts`, `commands/launch.ts`
- `skills/spec/SKILL.md`, `skills/spec/oversee-crew.md`

## Implementation guidance

Follow [technical.md §6](../technical.md#6-when) and [§7](../technical.md#7-the-two-apps). This comes before Codex because most of Anton's overseers run in Claude, and it builds the parts both apps share: the rule, the line and the old chat.

Try first whether the prompt hook also fires for notifications, or the end of the old chat's own wait is taken for a message from Anton.

The lines for workers and other sessions stay as they are. Remove the texts that tell an overseer to print a command and stop.

## Deliverables

The tasks are on the board: `phase tick overseer-continuity 5 <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

- A tab is opened by its own id, never "the one in front" (`docs/specs/_ledger/gotcha-iterm-scripting-writes-to-whatever-tab-is-in-front.md`).
- One reply repeats its token count on every line. Use the last one, never a sum.
