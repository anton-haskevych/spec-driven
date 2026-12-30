---
kind: decision
applies-to: [phase 4+, load-bearing]
created: 2026-12-30T03:04:08-08:00
---

# The commit that carries a branch's documents has one parent

Its parent is the merge base whose files it holds, also when there are several merge bases. A commit says that it contains everything its parents have. With all bases as parents and the files of the first, it claimed code that it lacked, became the next merge base, and later merges took that code back.

Tried on 18 cases with an outdated main merged between two saves: 11 merged code wrongly, 8 without a conflict, in the pull request too. With one parent none (`research/2026-12-30-probes/code-through-saves.ts.txt`). `no-notes-hard-cases` still has the mistake. It never changed code on main, so it couldn't see it.

Rejected: all bases as parents and their merged tree. It passed too, but needs an answer for bases that conflict.
