---
work: code
code: true
---

# Phase 4 · Keep decisions current through revisions and handoff

**Goal:** Keep the active instructions, task coverage and durable knowledge consistent when work changes shape or ownership.

**Outcome:** After a plan changes, the next worker sees the current decision, its reason and the evidence it replaced.

**Files to touch** (relative to `skills/spec/`)

- `update.md`, `handoff.md`, `references/{plan-changes,ledger,writing}.md`. Follow `references/crew/notes.md` for replacement and notification.
- `tools/plan/revision/`, `tools/plan/{record-writer,file-writer}.ts` only where an existing mutation path loses coverage
- `tools/tests/{plan-revision,phase-task,handoff-note,context-pickup}.test.ts` and the phase 2 example

## Implementation guidance

Carry the requested-result check from phase 1 and the decision context from phase 2 through the ordinary revision flow. For a move, split, consolidation, deferral or change of direction, identify what the changed work used to rely on and what its consumers still need. Copy no stale instructions into a new phase. Preserve task IDs and completion evidence according to the current mutation rules. Handle a change to a decision with no task edits too.

Use the [comparison example](../technical.md#fresh-worker-exercise). Move the benchmark earlier. Replace the dependency on live consolidation with a matched prototype. Keep the previous reason in history and the new reason and input in the active phase. Cover a later correction that narrows the cost cap, a finding during execution, and a no-code planning handoff. Keep sensitive context local to its authorized destination.

For an authorized transfer, two specs can each have an unrelated `[D1]`. Resolve the collision before the destination can count that label. Record the disposition, choose a label free on both sides and prepare the source task with the destination label before moving it. Preserve its substantive wording. For a separate board relabel use the individual task writer with the exact reviewed text in `--if-text`. Wait for confirmation before transfer. For files use a protected `changeTask` revision so history changes with the task. Reread and transfer the exact resulting text with existing origin, question and retirement protections. Preserve the mapping during interruption and reconcile a competing tick or wording change before continuing. Verify the destination identity and origin on reread and that its unrelated last reference remains protected throughout.

Follow [active corrections](../ledger/decision-active-corrections.md) with a running worker. Test both a user correction and an agent discovery, including a failed relay. Do not generate a dummy board edit to trigger news.

Reuse the existing ledger applicability and supersession rules. Keep immutable evidence intact. Pending notes can disappear when work finishes, so durable decisions must survive removal of the note. Test a concurrent edit or stale preview, a pending publication and an interrupted handoff. A failed save must retain the recoverable work and the previously accepted decision. No rewrite of unrelated phases or new user confirmation for a routine change.

See [release ownership and shared files](../pr-opening.md) before editing. Keep validation with the change that delivers the behavior.

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
