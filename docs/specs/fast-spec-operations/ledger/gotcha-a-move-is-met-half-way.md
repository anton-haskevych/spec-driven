---
kind: gotcha
applies-to: [phase 8]
created: 2026-12-23T07:08:21-08:00
---

# A store that is being moved is met half-way by every command

The move of the crews passed its tests and still jammed on real copies. What the next move (`claims-and-unsent`) should copy:

- **Not moved yet looks like empty.** One gate in front of all commands that read the new rows says why they are missing
  (`notMoved` in `crew/project-crews.ts`). Asking in single commands was forgotten in nine of twelve.
- **A saved state can mean less than its name.** `state: running` in a run file only meant "never paused". Count such rows in the
  real files before the import believes them.
- **Import row by row** (`oneByOne` in `crew/move/move-clone.ts`). The clash that jams it is the one nobody thought of.
- **Kill it through the real entry.** The kill test called `moveCrews` itself, so nobody saw that `isAllMoved` returned before the
  files were put away.
- **Looking must not move**, or trying a branch in a real project moves that project for good.
