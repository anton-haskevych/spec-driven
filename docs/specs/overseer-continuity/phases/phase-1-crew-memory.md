# Phase 1 · A new overseer knows what Anton said

**Goal:** Instructions are kept per crew, and any new overseer reads them.

**Outcome:** you never repeat yourself to a new overseer, and "what are you holding me to?" gets a straight answer. You still start the new chat yourself. Low risk.

**Files to touch** (under `skills/spec/tools/`)

- `crew/rules/instructions.ts`, `crew/crew-actions.ts`, `crew/overseer/instruction-store.ts`, `crew/overseer/briefing.ts` (new)
- `commands/crew/note.ts`, `commands/crew/instructions.ts`, `runtime/overseer-chat.ts` with one implementation per app (new)
- `hub/schema.ts`, `commands/crew/crew-commands.ts`, `commands/crew/show-crew.ts`, `commands/crew/tick-crew.ts`, and the lists `crew/crew-actions.ts` replaces
- `commands/crew/transfer-context.ts`, `runtime/claude/controller-history.ts`, `runtime/codex/controller-history.ts` (replaced)
- `skills/spec/oversee-crew.md`

## Implementation guidance

First check the table in [technical.md §1](../technical.md#1-what-this-builds-on) against the code. Then follow [§3](../technical.md#3-instructions).

The two history readers become `messages` in `runtime/overseer-chat.ts`. Today they drop ids and senders, and everything typed while the overseer works. In this phase the interface has only `messages`. Each later method comes with its first caller.

`crew/` has 96 files at its top level. New ones go into `crew/overseer/`, rules into `crew/rules/`, where a test keeps them free of files and clocks.

`oversee-crew.md` says when to note: whenever Anton says something that still counts after this turn, before acting on it.

## Deliverables

The tasks are on the board: `phase tick overseer-continuity 1 <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

`run_overseers` has to be here, not in phase 3: a person's message can already be left behind by a takeover done by hand.

How it was built and what three reviewers changed: [research/phase-1](../research/phase-1/). A crew that was running before this phase has no instructions yet. Its briefing shows the person's messages from the current overseer's chat instead.
