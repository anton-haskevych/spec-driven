---
kind: gotcha
applies-to: [phase 10a, 11, load-bearing]
created: 2026-12-23T20:28:25-08:00
---

# A clean folder doesn't say where its edits went

The copy of somebody's edits was deleted when the folder at that path was clean. It can be another folder, made again after somebody deleted the first one. Or a `git checkout .` cleaned it. Each time the only copy went.

Tell folders apart by `workspaces/folder-id.ts`, never by path. Ask `sync/left-copies.ts` where the files are: only that very version in `HEAD`, or a commit of this folder that changed the file, counts. A merge brings somebody else's version, a rebase an older one of one's own.

Replacing is deleting too. The simulator found that a new commit in a folder made again counted as proof (`two-people.test.ts`, "whatever becomes of a folder").
