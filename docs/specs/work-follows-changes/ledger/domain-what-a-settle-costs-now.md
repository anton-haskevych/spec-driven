---
kind: domain
applies-to: [phase 8, load-bearing]
created: 2027-01-01T22:28:46-08:00
---

# What a settle costs now, on the CRM board

Git processes, counted by the runner and by Git's own trace. Before: 2026-12-31, version 2.140.1, 156 specs. After: 2027-01-01, the code of phases 1 to 8, 162 specs, 7,254 documents.

| Case | Before | After |
|---|---|---|
| A round with nothing new | 141, 2.3 s | **0**, and no process starts |
| The same, made to run anyway | 141 | 0, 0.3 s |
| One changed spec, two merges to prove | not measured, at least 141 | 20 in all, 12 of them for the write. 0.7 s |
| One changed spec with 26 merges | | 89, 1.9 s |
| One changed spec with a release that failed and recovered | | 320 before the last fix, 44 after it |
| The first settle of a new version, nothing kept | | 79 once, 2.0 to 2.7 s |
| A backlog: 923 phases with 354 merges to prove, nothing kept | | 3,290 in 14 settles and 4 minutes. 3,000 questions, none twice. The first settle has 3,038 and took 50 s, the others 15 to 85 |

After the changed specs a second settle starts, because the board moved. It asks nothing.

- The backlog proved 875 of the 923 phases. The other 48 belong to finished specs that nobody waits for, which a settle leaves alone.
- What takes time in a backlog now is GitHub: ten merges a settle, 345 calls in all.
- A release that failed and then recovered asked about every later run, 147 of them. Now the newest one that has the merge decides (`recoveries` in `sync/release-observe.ts`).

**How.** The hub and the clone were copied, and `SPEC_HUB` named the copy. The board's port took each push for itself and sent nothing. `source: false` was handed to the ports, because a source checkout skips the release half. The release half was seen at work: it asked GitHub and wrote two phases as released again. What had been written on the board, kept in `git_answers` and stored in `release_checks` was taken away in the copy only. Installed was 2.141.0, which has none of this spec, so this is not a measurement of the release.
