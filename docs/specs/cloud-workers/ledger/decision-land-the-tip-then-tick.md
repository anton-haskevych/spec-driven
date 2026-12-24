---
kind: decision
applies-to: [phase 4, 4a, 5]
created: 2026-12-23T19:40:06-08:00
---

# Bring the cloud branch's tip to the phase branch first, then tick the commits that name tasks

A task is closed by the first commit that names it, so reading again gives the same answer. That commit is not what gets pushed. When the
phase branch moved and the worker merged it, only the merge fits on the phase branch. The commit before it is turned down forever, and
`publish/push-commit.ts` gives each tick back as "no longer on". Two reviewers tried it with the real function.

So: push the tip you read (through the release gate, never forced), then `recordTick` with `commit`. The tick refuses a commit that is on
the phase branch neither here nor on origin. If it stops between the two, the next read finishes it.

- Unfinished work after the named commit reaches the phase branch too. Closing does that anyway.
- When the phase's folder has commits origin lacks, don't push the tip past them: their own ticks would be given back. Treat it as a
  branch that moved.
