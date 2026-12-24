---
kind: gotcha
paths: [skills/spec/tools/runtime/claude/**, skills/spec/tools/runtime/overseer-chat.ts, skills/spec/tools/crew/start-request.ts]
seen-in: [overseer-continuity]
created: 2026-12-22T23:42:40-08:00
---

# In a Claude transcript, `human` alone doesn't mean a person typed it

A prompt our tools pass to `claude --bg` is stored as a `user` row with `origin.kind` `human`, like a typed one. A person's message also has a `promptSource`: `typed`, `queued` or `suggestion_accepted`. Require both, and start sessions only with a slash command. Any other source is unclear, not ours: 2.1.358 wrote `sdk` on the first message of a cloud session.

**A plain text prompt is marked `typed`.** Found on 2.1.358: `claude --bg "some text"` writes `promptSource` `typed` on its first message, so `claudeChat` takes our text for a person's words. A slash command as the prompt has no `promptSource` and is left out as the first message of its chat. So `overseerStart` (`crew/start-request.ts`) sends `/spec-driven:spec oversee-crew [<spec>]` and nothing in front of it. Whoever else starts a chat may not, so in a chat whose rows have `sessionKind` `bg` `claudeChat` calls the first message unclear, whatever its source. Later ones count as before.

Checked on 2.1.357 with such commands: four of four launched sessions had `human` and no `promptSource`. Messages from other agents are `peer`, notifications `task-notification`.

A message typed while the session works can arrive as an `attachment` row of type `queued_command` with origin `human`, not as a `user` row. A reader that looks at `user` rows only never sees it. A message that still waits in the queue is only a `queue-operation` row with `enqueue`, its text and no sender. `runtime/claude/overseer-chat.ts` reads all three.
