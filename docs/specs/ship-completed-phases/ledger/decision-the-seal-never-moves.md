---
kind: decision
applies-to: [phase 4a, load-bearing]
created: 2026-12-22T21:20:35-08:00
---

# The seal never moves

`sealed.head` stays at the commit that was checked. Whether a later tip still counts is derived from the sitter's saved pushes. The first plan moved the head with each push. The entry for a push is queued before the push, so a push that died would have sealed a commit nobody has. Two entries can also land in the other order.

The same reading decides for the tick, for `pr open` and for a PR on GitHub. A PR always decides before the branch does: once it exists, a different tip never drops the seal.
