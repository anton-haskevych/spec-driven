---
kind: gotcha
applies-to: [phase 3+, load-bearing]
created: 2026-12-31T23:05:26-08:00
---

# A failed Git call reads as "no" in three places

Fixed in phase 6 for everything the settle asks. Commands that use `containsCommit` still read a failure as "no".

`sync/settle.ts:48` and `plan/git-ancestry.ts:5` take every exit code but 0 for "no", and `addsNoCode` answers `false` when Git fails (`plan/merge-proof.ts:149-151`). A time limit gives 124. It was harmless while everything was asked again. Remembered, a slow moment of the Mac becomes "can't be proven".

`contains` in `core/contains-commit.ts` knows "unknown". Never store an unknown.
