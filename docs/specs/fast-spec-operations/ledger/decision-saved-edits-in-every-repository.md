---
kind: decision
applies-to: [phase 10]
created: 2026-12-22T16:24:35-08:00
---

# Unsaved edits are copied to the remote in every repository

Positions: only in private repositories, because a copy is pushed before anyone looked at it and this repo is public. Or everywhere, so handing over works the same.

Anton, December 22: "unsaved edits don't matter if it's private or public. I'd say just upload it everywhere". So the filter for secrets is the only protection in a public repository. Test it with real key formats, and name what was left out.
