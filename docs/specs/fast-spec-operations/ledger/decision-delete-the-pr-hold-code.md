---
kind: decision
applies-to: [phase 1]
created: 2026-12-22T16:41:16-08:00
---

# The unused PR-hold code is deleted now

Anton decided on December 22: delete the 11 PR-hold files with the 61 unused files they need, in one commit. The phase had said to keep them until `codex-runtime-support` phase 6 decides.

Keeping them would have kept about 7,000 dead lines, and Knip would have counted them as used. Holding and merging works today through `pr hold`, `pr merge` and babysit. The commit is named in `codex-runtime-support` phase 6, so the code can be brought back.
