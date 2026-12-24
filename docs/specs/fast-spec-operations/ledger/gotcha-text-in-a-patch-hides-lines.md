---
kind: gotcha
applies-to: [phase 10a, load-bearing]
created: 2026-12-23T20:28:25-08:00
---

# Four ways a key hid from the check of a patch

Whoever changes `sync/added-lines.ts` or `sync/outgoing-commits.ts` keeps these covered. Each let a key out when it was tried:

- Without `--text` Git prints nothing for a file it takes for binary, also for text with `-diff` in `.gitattributes`.
- `/^\0/m` also matches after a carriage return, so a commit was cut in two and the second half was not checked.
- An added line `++ "b/f"` looks like the header of another file. The header ends at the first `@@`.
- `log.showRoot=false` hides the first commit, and `--diff-merges=remerge` shows nothing of a merge of more than two branches.

What was checked is what is pushed: pass the id of the commit, never `HEAD`. A check that fails means that the commit stays.
