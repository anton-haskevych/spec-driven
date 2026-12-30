---
work: code
code: true
---

# Phase 7 — The rest behind the ports

**Goal:** Everything else uses the local port or is an approved exception.

**Outcome:** The code has one clear place for each outside call, and most tests no longer need Git.

**Files to touch:**
- `skills/spec/tools/core/{git,local-git,run,remote-push}.ts`
- the list of exceptions from phase 2

## Implementation guidance

Read [Ports and enforcement](../technical.md#ports-and-enforcement) and the [inventory](../research/2026-12-29-wave-1-outside-calls-and-enforcement.md) of every outside call. Rebuild the inventory first, main will have moved.

The types are there since phase 2. Hand each command the local one, then move callers in groups by folder. Each group makes the list shorter.

`card add` stays on the list: it quotes a number at once that has to be unique between two computers. It took 0.8 s.

Approved exceptions at the end: claims, cloud starts, merges, releases, code pushes, the hosts' own programs, `card add` and the sync. While building, two kinds were made wider: a start here asks for the lanes it shares files with, and what is published on main starts from main.

Stop when what is left is approved. Don't move code only for its looks.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
