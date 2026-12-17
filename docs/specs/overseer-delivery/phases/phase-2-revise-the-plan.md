# Phase 2 · Revise the plan in one request

**Goal:** Apply a requested reorganization without requiring the agent to reconstruct the plan or publish a sequence of partial edits.

**Outcome:** Change priorities and reorganize work in one conversation. A fresh agent sees the agreed plan and any conflicting changes are explained before saving.

**Files to touch:**
- `skills/spec/tools/commands/{plan,ready}.ts`
- `skills/spec/tools/plan/{read-plans,state-source,plan-diff,phase-writer,record-writer,file-writer}.ts`
- `skills/spec/tools/plan/ops/{change,move,set,split,task}.ts`
- `skills/spec/tools/plan/docs/{spec-doc,phase-doc,spec-plan}.ts`
- `skills/spec/tools/board/{rank,joined-activity,lanes}.ts`
- `skills/spec/tools/ready/refs.ts`
- `skills/spec/tools/pr/groups.ts`
- `skills/spec/tools/runtime/codex/{ordinary-planning,ordinary-work}.ts`
- `skills/spec/{SKILL,create,update,review}.md`

## Implementation guidance

Build [one plan view and one revision](../technical.md#2-one-view-and-one-revision). The agent handles business meaning. The tool owns references, task identity, validations and the combined write. Reuse the existing readers and edits. Keep the initial creation command and individual operations working. Show a short impact summary and any unanswered decision. Avoid repeating successful checks in each model turn.

Recreate the directory incident with synthetic fixtures. Fold seven responsibilities into their new owners while keeping the seven approval requirements open. Transfer three responsibilities from a neighboring plan and redirect its consumer. Check that a fresh read shows no phantom assignment or pending review for the old work. Preserve unchanged tasks and completed evidence. Check a moved task still awaiting publication cannot silently satisfy a downstream requirement.

Exercise ties, a long preferred order and the existing no-preference behavior. With one slot, the calendar prerequisite should win. With spare capacity, independent hosting remains available. Identify real conflicts without turning a ranking into a chain of mandatory waits.

Include two specs with the same local task number and an open gate. Verify the destination still asks for approval. Interrupt a mixed transfer between stores and prove a fresh session can finish it without losing or duplicating work. A queued local change cannot confirm a remote save. Exercise stale inputs on retry.

## Deliverables

The tasks are on the board: `phase tick overseer-delivery 2 <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

Use agent-readable names such as `fromPhase` and `toPhase`. A normal request should require no custom script or manual board repair. Do not recreate an existing plan with `plan apply`, which allocates new task identities. Test a concurrent tick or move between preview and save. Interrupt after board confirmation but before publishing guidance. A fresh session should describe the saved plan and finish only the outstanding publication.
