---
kind: decision
applies-to: [phase 11, load-bearing]
created: 2026-12-23T19:04:22-08:00
---

# Prune alone decides which folder is removed, nobody notes one for later

The first plan had a table: `finish` notes its own folder, and somebody removes it once the session is gone. Three council seats turned it down on December 23. A row misses every session that died before `finish`, and a folder whose PR is merged later without another `finish`. A row for a PR that was closed would be tried for ever.

What prune looks at already proves it: the group is finished, its work is on main or in the shared branch, and nobody is there. Two things kept the last folder of a spec: prune skips the folder it runs from, so another process has to run it, and `trees/prune.ts` never gives the final PR's branch an owner.

So `trees prune --auto` without `--spec` takes the finished groups of every spec. A crew's tick and opening a spec start it in the background, at most once an hour per clone. A removal takes minutes in CRM, so it holds a hub lease on the path that placing a session respects.

Built as `trees/sweep.ts` (the hour is a hub lease that nobody gives back) and `trees/folder-turn.ts`. A folder that was just placed can't be removed for ten minutes, because its new session has no claim yet. A shared branch that a later one replaced is found by its name (`continuedSpec`). A Codex session starts no sweep, because that process couldn't tell a Codex session it doesn't see.
