---
kind: gotcha
paths: [skills/spec/tools/hooks/**, skills/spec/tools/runtime/claude/prompt-sender.ts, hooks/hooks.json]
created: 2026-12-24T05:28:47-08:00
seen-in: [overseer-continuity]
---

# Claude's prompt hook fires for notifications and other sessions too, and doesn't say who wrote

`UserPromptSubmit` comes for a person, for the end of the chat's own background command and for a message of another session. The payload names no sender, and the transcript has the row only after the hook. Look at the wrapper in `prompt`: `<task-notification>` or `<cross-session-message `. `isPersonsMessage` in `runtime/claude/prompt-sender.ts` does.

Tried on 2.1.358 with background chats, one of them typed into through `claude attach`, idle and in the middle of a turn. 300 ms after the hook began the row was still missing. Without the check the end of an old overseer's own `crew wait` counts as a message from the person.

The size of the window (`context_window.context_window_size`) is in the payload of `PostToolBatch`, `PostToolUse` and `Stop`, not in this one.
