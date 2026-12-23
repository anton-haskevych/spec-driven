---
kind: decision
applies-to: [phase 7+]
created: 2026-12-23T07:18:23-08:00
---

# The merge base of a folder is kept with its two commits

The council said to work it out each time. In CRM one takes up to 0.36 s, for 20 folders. The same two commits always have the same one, so `folders` keeps it with the folder's head and main's tip. A folder without one (shallow clone) isn't kept and is asked again.

Commits on no remote are still counted each time, because a push changes them and moves neither commit.
