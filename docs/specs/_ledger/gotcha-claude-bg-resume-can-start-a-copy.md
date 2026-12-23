---
kind: gotcha
paths: [skills/spec/tools/runtime/claude/**, skills/spec/tools/launch/**, skills/spec/tools/crew/tell-worker.ts]
created: 2026-12-22T23:08:35-08:00
seen-in: [fast-spec-operations]
---

# `claude --bg --resume` starts a copy unless the session is stopped, listed and named by its full id

Pass the full session id and no other flag, only to a session that has ended and is still listed. Then compare the id it prints. Any other id is a second worker with the same conversation, in the same folder.

Tried on 2.1.357. An idle session, a short id or an added flag each gave a copy, with exit code 0 and one `note:` line. A session removed with `claude rm` comes back under its own id, but without its name, model and permission mode.
