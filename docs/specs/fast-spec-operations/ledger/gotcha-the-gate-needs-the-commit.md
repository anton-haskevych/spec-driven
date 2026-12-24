---
kind: gotcha
applies-to: [phase 10a, 11, load-bearing]
created: 2026-12-23T21:02:38-08:00
---

# A push gate that only knows the branch lets a key through

The end of a turn, a tick and `claim take` each checked their commit for keys before they pushed. `finish`, `publish-docs`, `merge-back` and `push` asked only `pushGate(branch)`, so a commit that was held back left a minute later, and closing was called fine.

`PushGate` now takes the commit that is about to leave. `undefined` means that nothing new leaves, and whoever writes a new push has to say so. A snapshot of documents passes it, because the branch brought the same content just before. The simulator uses `pushGateOn`, which knows no commit. Its callers check the commit themselves.

`--cleared <commit>` names one commit, never all, and works in a lane too. A crew worker doesn't use it on its own: it parks the phase.
