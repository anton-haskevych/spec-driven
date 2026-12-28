---
work: code
code: true
---

# Phase 2 — Read only the work a spec needs

**Goal:** Make the cost of joining and tidying follow the size of the requested plan.

**Outcome:** A session can join or tidy a plan without reading every other plan in every folder. The risk is overlooking an uncommitted change in another folder.

**Files to touch:**
- `skills/spec/tools/commands/join.ts`
- `skills/spec/tools/commands/join-tidy.ts`
- `skills/spec/tools/plan/join-copies.ts`
- `skills/spec/tools/plan/join.ts`
- `skills/spec/tools/plan/join-tasks.ts`
- `skills/spec/tools/plan/tidy-holders.ts`
- `skills/spec/tools/plan/file-obligations.ts`
- `skills/spec/tools/mainline/committed-files.ts`
- `skills/spec/tools/workspaces/plan-changes.ts`
- `skills/spec/tools/tests/join-command.git.test.ts`
- `skills/spec/tools/tests/join-read-fixture.ts`
- `skills/spec/tools/tests/plan-join.test.ts`

## Implementation guidance

Follow [the read contract](../technical.md#reading-one-plan). Check the requested plan at known roots and possible alternate roots. Preserve the difference between an untouched old copy and work done since its branch point. Look for local changes even on a merged branch. Reuse scoped answers when checking which files are held. Keep broad reads available for callers that really need the full project.

Calculate cleanup edits before asking who holds them. An empty edit set ends the operation. Keep blocker detection for files that would actually change. If a specific read is uncertain, protect the affected work and identify the failed operation accurately.

**Regression.** Extend the existing join scenario with an unrelated folder that rejects broad status and a merged folder where Beta was just checked and Alpha still shows an old tick. Main reopened Alpha. Require Alpha open and Beta done with its evidence. Record both runners and reject broad or unrelated status. Repeat tidy in the joined-plan case and require zero holder scans and zero remote holder fetches. Reuse current cleanup coverage for protected files.

## Phase-local notes

Crew enrollment can prove a squash merge even when Git ancestry cannot. Compare local edits against that landed head. Ordinary join uses the merge base. Validate inherited task evidence and deployment against the same baseline used for import.

## Deliverables

The tasks are on the board: `phase tick fast-and-reliable-workflow 2 <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
