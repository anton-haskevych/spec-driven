---
needs: [10, 12]
pr: G
---

# Phase 12a — Who may act on a phase, the same everywhere

**Goal:** Every command gives the same answer to whether this session may act on a phase, and its text promises only what it does.

**Outcome:** a session that lost its phase can't push over the new owner's work, and taking a phase over works when you ask for it. Low risk: small fixes after phases 10 and 12.

**Files to touch** (under `skills/spec/tools/`):
- `tests/release-hold.git.test.ts` and the rule it meets
- the commands `claim take --take-over` and `merge-back --push`
- the real Git tests named by phase 12

## Implementation guidance

The workers of phases 10 and 12 left these open on December 23. Their notes on the board and their ledger entries say more.

Phase 11 is built at the same time on group F and rewrites closing. Stay out of `close/` and the handoff files, and merge back often.

The real Git tests are named by this phase, so run those, three files at a time.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
