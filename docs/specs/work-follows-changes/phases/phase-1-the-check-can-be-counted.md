---
work: code
code: true
shape: harness-first
---

# Phase 1 — The real check can be counted

**Goal:** A test runs the real settle on a made-up board and counts every Git process.

**Outcome:** Nobody notices anything. From here on we can prove that the background check got cheaper, and see it when it gets expensive again.

**Files to touch:**
- skills/spec/tools/sync/settle.ts (new)
- skills/spec/tools/sync/settle-ports.ts (new)
- skills/spec/tools/sync/keep-current.ts
- skills/spec/tools/plan/record-seen-prs.ts
- skills/spec/tools/sync/live-policy.ts
- skills/spec/tools/tests/many-merges.ts (new)
- skills/spec/tools/tests/fake-history.ts
- skills/spec/tools/tests/simulator/ (new file)

## Implementation guidance

Build the tool that the other phases prove themselves with. Today no test that runs every time touches the real settle: its port is private in `keep-current.ts`, and `recordSeenPrs` makes its own record port from the runner. Every later claim of this spec is a count, so a wrong counter would prove nothing. [Which fixtures exist and where they answer wrongly](../research/2026-12-31-craft-names-tests-and-what-goes.md) is worth opening first.

Give the settle one file, `sync/settle.ts`, that takes its ports from outside, and change nothing it does. Build the fixture and see the merge proven with the code of today first, so that the move has a test. `settle.ts` is only the order of the steps. The real ports are built in `settle-ports.ts` and nowhere else. The fixture needs specs with finished tasks that name commits, PR documents that say merged, merged PRs in `pulls`, and a history in which some commits are on main and some are not. Keep two sizes, because later phases compare a small and a large board.

## Deliverables

The tasks are on the board: `phase tick work-follows-changes <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

- `withCommits` answers "no origin", and then the settle returns at once and a count of 0 is green. See it prove a merge before you count.
- `fake-history.ts` says "yes" to `--is-ancestor` for siblings and "no" for a missing commit. `one-search`, `eight-crews` and `board-folder-look` use it too.
- `fakeRecord().readBlob` hashes every file again for each document. With a large board that can eat the simulator's 3 seconds.
