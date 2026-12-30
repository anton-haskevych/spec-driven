---
kind: decision
applies-to: [phase 5, 6]
created: 2026-12-30T03:04:08-08:00
---

# A push that carries the branch doesn't take main's turn

Only a push of documents alone waits for its turn on this computer. One that also carries the branch runs the project's hook on the branch's code, which can be minutes of tests, and every other session's save would wait. When main moved meanwhile, the next push has only documents and takes the turn.

Rejected: the turn from the fetch to the answer for every save (first version of the spec), and pushing the branch alone first, which is the extra trip that the one push saves.
