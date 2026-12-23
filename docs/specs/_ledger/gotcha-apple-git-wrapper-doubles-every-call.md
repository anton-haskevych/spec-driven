---
kind: gotcha
paths: [skills/spec/tools/core/git-process.ts, skills/spec/tools/core/run.ts]
seen-in: [fast-spec-operations]
created: 2026-12-23T07:52:34-08:00
---

# On a Mac /usr/bin/git is a wrapper that doubles every call

`/usr/bin/git` looks up Xcode each time: 11 ms instead of 5, and a command makes 25 to 60 calls. `core/git-process.ts` starts Xcode's Git directly. `/var/db/xcode_select_link` exists only when somebody chose an Xcode, so without it the default places count, Xcode first and then the Command Line Tools.

In a sandbox the wrapper also prints an error about its cache, and reads that expect an empty stderr then fail with "cannot verify published document paths and blobs".
