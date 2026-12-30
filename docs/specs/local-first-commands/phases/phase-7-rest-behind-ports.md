---
work: code
code: true
---

# Phase 7 — The rest behind the ports

**Goal:** Everything else uses the local port or is an approved exception.

**Outcome:** New plans, cards and sessions save at once too. The code has one clear place for each outside call, and most tests no longer need Git.

**Files to touch:**
- `skills/spec/tools/core/{git,local-git,run,remote-push}.ts`
- `skills/spec/tools/commands/plan.ts`
- `skills/spec/tools/commands/card/land.ts`
- `skills/spec/tools/commands/session.ts`
- the list of exceptions from phase 2

## Implementation guidance

Read [Ports and enforcement](../technical.md#ports-and-enforcement) and the [inventory](../research/2026-12-29-wave-1-outside-calls-and-enforcement.md) of every outside call. Rebuild the inventory first, main will have moved.

Give local and remote Git different types, so a command that gets the local one can't compile a push. Then move callers in groups by folder. Each group makes the list shorter.

New plans, cards and session documents still write to GitHub while the caller waits. Two reasons are recorded: a card quotes its number at once, and a new plan was never queued so that nobody builds on one that didn't arrive. Numbers have to stay unique between two computers, so solve that first or leave `card add` on the list with that reason. It took 0.8 s.

Approved exceptions at the end: claims, cloud starts, merges, releases, code pushes, the hosts' own programs and the sync.

Stop when what is left is approved. Don't move code only for its looks.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
