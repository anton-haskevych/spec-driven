---
kind: gotcha
applies-to: [phase 7, 8, load-bearing]
created: 2027-01-01T21:47:59-08:00
---

# A time limit turns helper questions into false facts

The big questions to Git knew "unknown". The small ones beside them didn't: a shallow check that failed read as "cut clone", a `cat-file -e` that failed as "missing", and both were saved as things this clone can't answer. Without a limit that hardly ever happened. Whoever gives a command a limit has to look at each `code === 0` behind it. `lacksCommit` (`core/local-commits.ts`) has three answers, `hasCommit` still has two.

The same with "had to wait": handed on as `undefined` or `false` it became "changed paths unavailable" and "release failed" on a phase.
