---
kind: decision
applies-to: [phase 1+]
created: 2026-12-30T02:54:37-08:00
---

# Whether a setup or check folder has work of its own is read from its branch's reflog

`followBase` may move such a folder sideways, with `checkout -B <branch> <sha> --no-overwrite-ignore`, only when origin says that it has no such branch and the reflog knows nothing but "created", "reset to" and fast-forwards. No reflog, or any other entry, counts as work.

Rejected: counting commits that no other ref has. After every release the shared branch is squashed and deleted, so its old commits would count as the folder's own and it would never move again. And `--exclude` given a full ref name in front of `--branches` silently excludes nothing, counts 0 and drops real work (tried).
