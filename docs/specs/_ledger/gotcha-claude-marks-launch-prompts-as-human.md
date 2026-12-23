---
kind: gotcha
paths: [skills/spec/tools/runtime/claude/**, skills/spec/tools/runtime/overseer-chat.ts]
seen-in: [overseer-continuity]
created: 2026-12-22T23:42:40-08:00
---

# In a Claude transcript, `human` alone doesn't mean a person typed it

A prompt our tools pass to `claude --bg` is stored as a `user` row with `origin.kind` `human`, like a typed one. A person's message also has a `promptSource`: `typed`, `queued` or `suggestion_accepted`. Require both.

Checked on Claude Code 2.1.357: four of four launched sessions had `human` and no `promptSource`. Messages from other agents are `peer`, notifications `task-notification`.

A message typed while the session works can arrive as an `attachment` row of type `queued_command` with origin `human`, not as a `user` row. A reader that looks at `user` rows only never sees it. `runtime/claude/controller-history.ts` skips these today, and it also skips rows written after the session changed folder.
