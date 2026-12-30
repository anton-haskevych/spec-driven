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
- `skills/spec/tools/plan/revision/{preview,view}.ts`
- `skills/spec/tools/playbook/settings.ts`
- `skills/spec/tools/workspaces/clone-hub.ts`
- `skills/spec/tools/core/ask-origin-once.ts`

## Implementation guidance

In a 2.5 s `status`, loading all 551 specs took 0.9 s and starting small processes 0.6 s. Read [One spec, one read](../technical.md#one-spec-one-read).

The answer must stay the same. A spec's status depends on others through waits and relations, in both directions: "needed by" is computed from the other side. Load those links from what the hub has of main, then read only the linked specs. Build on `nodesAround`, don't write another loader. This checkout's own edits still count.

Two tests: the narrow load answers like the full one, also with links in both directions and required checks, and it reads as many specs among 1,000 as among 10. The second one belongs next to the crew test of phase 1, where `verify` always runs it.

`graph` reads files only, so its marks for plans on the board can be wrong. Fix that where it falls out of the change.

Commands about all specs (`list`, the board) have to be under a second too. Parsing 551 specs from disk took 0.9 s, so take them from what the hub has of main in one read and parse only what the list shows. This checkout's own edits still count.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
