---
work: code
code: true
---

# Phase 1 · Preserve the requested result

**Goal:** Use existing plan validation to catch a declared result that loses its last delivering task.

**Outcome:** An explicitly requested comparison or implementation stays visible when the plan is created or edited.

**Files to touch** (relative to `skills/spec/`)

- `references/layout.md` for the declaration convention
- `tools/plan/{requested,apply,entry-tasks,deliverables,file-writer,record-writer}.ts`, `tools/plan/revision/preview.ts`, `tools/commands/plan.ts`
- `tools/doctor/{file-check,run,task-phases}.ts`, `tools/phases/validate.ts` and the existing task edit callers
- `tools/tests/{plan-apply,new-spec-plan,doctor-file,doctor-joined,phase-task,plan-revision}.test.ts`

## Implementation guidance

Start with the [intent example and compatibility rules](../technical.md#intent-and-structural-coverage). A user can ask for an evaluation even if the answer leads to no further phase. Preserve that result without authorizing implementation. Use the existing work kinds. Reconcile the validator and its tests from local prototype `99c7ce661` against current main if available. The prototype spans later phases too. Keep this change to declarations, parsing, validation and the callers that actually save plans.

Exercise actual board-backed and file-backed inputs, including local pending edits, through the current reader. Check a malformed declaration, duplicate definition, example inside a fence, an approval bearing the only label, a completed task, retirement and an older unlabelled plan. Use the real task text without evidence suffixes. A shared result may have several delivering tasks.

Check initial writes and proposed changes before persisting. A split or move preserving coverage succeeds as a unit. Dropping the final reference fails without touching tasks, unrelated edits or queued writes. Compare the original and proposed sets of uncovered results so repair remains possible. Test a stale preview using current version protections. Do not rely on the author having run doctor first.

Ship the structural check independently. Its guarantee ends at identifiable task coverage. A misleading label can pass, which is why [the review phase](phase-3-review.md) checks meaning.

See [release ownership and shared files](../pr-opening.md) before editing. Keep validation with the change that delivers the behavior.

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
