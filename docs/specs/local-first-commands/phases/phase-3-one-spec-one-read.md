---
work: code
code: true
---

# Phase 3 — One spec loads one spec

**Goal:** A question about one spec reads that spec and what it is linked to.

**Outcome:** Opening or checking one spec answers in under a second and stays that fast when there are thousands. Low risk.

**Files to touch:**
- `skills/spec/tools/graph/nodes.ts`
- `skills/spec/tools/commands/{context,graph}.ts`
- `skills/spec/tools/plan/revision/preview.ts`
- `skills/spec/tools/playbook/settings.ts`
- `skills/spec/tools/workspaces/clone-hub.ts`

## Implementation guidance

In a 2.5 s `status`, loading all 551 specs took 0.9 s and starting small processes 0.6 s. Read [One spec, one read](../technical.md#one-spec-one-read).

The answer must stay the same. A spec's status depends on others through waits and relations, in both directions: "needed by" is computed from the other side. Load those links from what the hub has of main, then read only the linked specs. This checkout's own edits still count.

`graph` reads files only, so its marks for plans on the board can be wrong. Fix that where it falls out of the change.

Commands that are about all specs (`list`, the board) keep reading all of them, once.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
