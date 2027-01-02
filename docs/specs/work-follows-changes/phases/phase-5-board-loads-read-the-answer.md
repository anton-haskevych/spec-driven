---
work: code
code: true
---

# Phase 5 — Board loads read the answer

**Goal:** Loading the board works out merges from kept answers and asks Git nothing about them.

**Outcome:** Lists, the board page and overseers no longer repeat the background check in front of you.

**Files to touch:**
- skills/spec/tools/board/load.ts
- skills/spec/tools/plan/seen-prs.ts
- skills/spec/tools/crew/release-check.ts
- skills/spec/tools/board/inputs.ts
- skills/spec/tools/commands/crew/tick-ports.ts
- skills/spec/tools/commands/crew/tick-world.ts

## Implementation guidance

`board/load.ts:190` runs the same comparison over all specs on each load and writes nothing. The page loads at most every 5 seconds, and crews after each change. Its result is used for two things: PR documents as GitHub has them now, which asks Git only for a spec with a branch of its own (`staleForDoc`), and merges that aren't on the board yet, which become one line for an overseer (`crew/release-check.ts:69`). Work out both as today, with the type from phase 6 that never asks.

**The danger is the advice.** When no owed merge is found, `mergeWaitLine` tells an overseer to clear the wait, and with it a real dependency. With kept answers only, a merge the check hasn't seen yet looks the same as one that can't be proven. So: an answer is missing for this producer **and** the project's row isn't current ([words](../technical.md#words)) → a normal tick records it. In every other case today's line, also for an open task, a PR without a head and a waiter that only exists in files.

Keep what people see. A PR that merged a moment ago shows as merged at once, also before its spec was judged.

## Deliverables

The tasks are on the board: `phase tick work-follows-changes <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

- The memo of PR #224 has other users (`commands/crew/continue.ts`, `pr/actions/open.ts`, `pr/actions/next-pr.ts`, `plan/pr-sync-send.ts`).
- `staleForDoc` asks for an ancestor for specs that ship from one branch of their own. Look at how often that happens before you touch it. An earlier spec blamed this loop wrongly (`gotcha-ancestry-loop-is-the-folders`).
- `list --local` started 41 Git processes, 16 of them `merge-base`. Folders have a share in that and stay.
