---
work: code
code: true
---

# Phase 1 · Preserve the requested result

**Goal:** Use existing plan validation to catch a declared result that loses its last delivering task.

**Outcome:** An explicitly requested comparison or implementation stays visible when the plan is created or edited.

**Files to touch** (relative to `skills/spec/`)

- `references/layout.md` for the declaration convention and `references/{phases,without-code}.md` for a requested recommendation
- `tools/plan/{requested,apply,entry-tasks,deliverables,file-writer,record-writer}.ts`, `tools/plan/revision/preview.ts`, `tools/commands/plan.ts`
- `tools/doctor/{file-check,run,task-phases}.ts`, `tools/phases/validate.ts` and the existing task edit callers
- `tools/plan/{read-plans,saved-new-plan,plan-intents,ops/change}.ts`, `tools/plan/revision/{decision,save-here,saved-revision,transfer}.ts`
- `tools/tests/{plan-apply,new-spec-plan,doctor-file,doctor-joined,phase-task,plan-revision,plan-revision-saved}.test.ts`

## Implementation guidance

Start with the [intent example and compatibility rules](../technical.md#intent-and-structural-coverage). A user can ask for an evaluation even if the answer leads to no further phase. Preserve that result without authorizing implementation. Use the existing work kinds. Reconcile the validator and its tests from local prototype `99c7ce661` against current main if available. The prototype spans later phases too. Keep this change to declarations, parsing, validation and the callers that actually save plans.

Exercise actual board-backed and file-backed inputs, including local pending edits, through the current reader. Check a malformed declaration, duplicate definition, example inside a fence, an approval bearing the only label, a completed task, retirement and an older unlabelled plan. Use the real task text without evidence suffixes. A shared result may have several delivering tasks.

Follow [the save and replay rules](../technical.md#where-the-check-runs). Exercise two edits that each remove a different task covering the same result. After the first lands, the second must preserve the last reference, including on delayed send. Test recovery and retry without duplicates, a guide-only change after preview, a completed replacement skipped at replay, and a successful batched move. Check assembled file drafts separately from managed writes.

Use [the replay cases](../ledger/decision-coverage-replay.md) with a second step that could still land after the promised replacement was skipped. Exercise an individual edit from a checkout older than the known published declaration. Check both full and scoped doctor when a frozen plan lacks a record or one phase cannot be read. Keep the parsing and comparison in focused shared helpers.

Run a standalone comparison with no downstream phase through creation, save and doctor. A design recommendation to keep the current reader can finish with evidence. The same label on an unused routine check must still fail. Keep phase 2's authoring and phase 3's review examples aligned.

Ship the structural check independently. Its guarantee ends at identifiable task coverage. A misleading label can pass, which is why [the review phase](phase-3-review.md) checks meaning.

See [release ownership and shared files](../pr-opening.md) before editing. Keep validation with the change that delivers the behavior.

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
