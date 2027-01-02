---
work: code
code: true
---

# Phase 7 — A check that runs too long stops and says so

**Goal:** A settle ends after a minute, keeps what it finished, and a failure reaches whoever looks at the board.

**Outcome:** A large backlog is worked off a minute at a time while everything else stays fast. When the check is stuck, you read which spec it is and when it is tried again.

**Files to touch:**
- skills/spec/tools/sync/settle.ts
- skills/spec/tools/sync/judged-projects.ts
- skills/spec/tools/plan/git-answers.ts
- skills/spec/tools/sync/look-main.ts
- skills/spec/tools/sync/keep-current.ts
- skills/spec/tools/sync/freshness.ts
- skills/spec/tools/sync/stuck-specs.ts
- skills/spec/tools/commands/crew/tick-crew.ts

## Implementation guidance

A settle has no limit today, and its failure is written where nobody reads it. Anton's brief asks that a job that takes too long stops by itself and says so. [Limits](../technical.md#limits) has the numbers, which are proposals. This is a limit for one job. He cut a limit for all background Git on 2026-12-29, so don't build that.

Git calls block the process, so no timer inside can fire during one. Give each call its own limit, and look at the clock before each question. When the minute is over, go on with kept answers only: everything asked so far is kept, and the next start continues there. The words are in [design](../design.md#what-people-and-agents-read). The reasons are a fixed list, and the raw error stays in the hub. Say it once per spec and reason: the entry in `judged_projects.stuck` remembers what was told. An overseer reads it in the tick after a wait ([why](../ledger/decision-who-hears-that-a-spec-is-stuck.md)). Work that is left after a minute is normal and says nothing.

## Deliverables

The tasks are on the board: `phase tick work-follows-changes <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

- `synced.release_problem` also holds ordinary waits. Don't show it. Stop writing it, and leave the column for older versions.
- `synced.problem` also stops settling. Don't use it for this.
- Low priority has to reach the Git processes too.
