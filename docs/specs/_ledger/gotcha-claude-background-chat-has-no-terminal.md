---
kind: gotcha
paths: [skills/spec/tools/launch/**, skills/spec/tools/commands/crew/rotate.ts]
created: 2026-12-24T05:28:47-08:00
seen-in: [overseer-continuity]
---

# A background chat of Claude doesn't know its terminal: `TERM_PROGRAM` is gone

`claude --bg` removes `TERM_PROGRAM` and `LC_TERMINAL` from the environment. `ITERM_PROFILE` and `TERM_SESSION_ID` stay, and they come from wherever Claude's background service was started. `pickTerminal` takes `ITERM_PROFILE` for iTerm only when nothing else is known, and the script stops when iTerm doesn't run.

Seen on 2.1.358. A crew's second chat is such a chat, so without this only the first move would open a tab. `osascript` from there opened one in 0.7 s without taking the focus, and macOS asked for no permission.
