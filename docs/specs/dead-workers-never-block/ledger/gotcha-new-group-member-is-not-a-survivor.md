---
kind: gotcha
applies-to: [phase 3+]
created: 2026-12-21T23:44:13-08:00
---

# A new process in the group is not always left over from the dead one

An agent's shell runs several commands in one process group. "Any new member of the group is a survivor" refused recovery whenever something else ran beside it. That was the packaged publish test failing "3 of 3" for one session and never for another. `lockState` in `workspaces/abandoned-lock.ts` skips a newcomer whose chain of parents reaches a process that was in the group before the lock.

Only on macOS. Linux may hand an orphan to a member of the group, so there every newcomer holds.
