# Phase 4 · Codex moves by itself

**Goal:** The same for a crew that runs in Codex.

**Outcome:** a Codex crew keeps going through as many threads as it needs, and the old one links to the new one. Medium risk: Desktop has to show the new thread.

**Files to touch** (under `skills/spec/tools/`)

- the Codex implementation of `runtime/overseer-chat.ts` (`size`, `permissions`, `show`), with a row parser for `sessions/usage.ts`
- the Codex side of `hooks/after-step.ts` and the prompt hook, only if they don't reach an overseer yet
- `skills/spec/native-entry.md`

## Implementation guidance

Phase 5 built the shared parts. What is Codex's own is the rest of its `OverseerChat` and starting an independent thread in the same project. `crew/` doesn't change. See [technical.md §7](../technical.md#7-the-two-apps).

Try first whether Desktop shows a thread the adapter started and whether that thread can run a crew. If a hook file has to change, Anton must trust it again (`docs/specs/_ledger/gotcha-changed-codex-hooks-stop-the-codex-install.md`). Avoid that if the hooks from `fast-spec-operations` already reach these files.

## Deliverables

The tasks are on the board: `phase tick overseer-continuity 4 <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

The largest gap between a token count and the end of a tool result was 1 MB. Read the log in growing steps, as the Claude reader does.

Tried first and built after that: [the trial](../research/phase-4/2026-12-24-trial.md), [the plan](../research/phase-4/2026-12-24-plan.md), [what the reviewers changed](../research/phase-4/2026-12-24-council.md). `crew/` changed in one place, the name of the tool that writes to another chat.
