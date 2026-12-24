---
kind: gotcha
paths: [skills/spec/tools/runtime/codex/**, skills/spec/tools/launch/open-chat.ts]
seen-in: [overseer-continuity]
created: 2026-12-24T06:23:43-08:00
---

# Only the server that has a Codex thread loaded can write to it, and Desktop has its own

A thread our tools start lives on the shared server (`codex app-server daemon`). Desktop shows it and can't type in it: `thread/resume` fails with `already has an active writer` until about a minute after its last turn. Start a chat for a person as `runtime/codex/next-chat.ts` does.

Seen on December 24, 2026 with Codex 0.179 and 0.180:

- **The other way round** the shared server reads a thread of Desktop, calls it `notLoaded` and its running turn `interrupted` with `completedAt: null`.
- **`thread/queue/add` crosses servers.** The one that has the thread loaded takes the message when it is idle, or when it loads the thread. A turn that runs keeps it waiting.
- **Rights don't travel by themselves.** Without `thread/settings/update` before its first turn a thread gets the defaults of whoever loads it, and a `workspaceWrite` sandbox comes back as full access.
- **One answer may hold 2 MB** (`MAX_FRAME_BYTES`). `thread/read` with all turns is larger for every long chat. Read `thread/items/list` in small pages with `deferImages`.
