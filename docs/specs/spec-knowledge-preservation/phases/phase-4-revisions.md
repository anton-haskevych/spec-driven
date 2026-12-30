---
work: code
code: true
---

# Phase 4 · Keep decisions current through revisions and handoff

**Goal:** Keep the active instructions, task coverage and durable knowledge consistent when work changes shape or ownership.

**Outcome:** After a plan changes, the next worker sees the current decision, its reason and the evidence it replaced.

**Files to touch** (relative to `skills/spec/`)

- `update.md`, `handoff.md`, `references/{plan-changes,ledger,writing}.md`
- `tools/plan/revision/`, `tools/plan/{record-writer,file-writer}.ts` only where an existing mutation path loses coverage
- `tools/tests/{plan-revision,phase-task,handoff-note,context-pickup}.test.ts` and the phase 2 example

## Implementation guidance

Carry the requested-result check from phase 1 and the decision context from phase 2 through the ordinary revision flow. For a move, split, consolidation, deferral or change of direction, identify what the changed work used to rely on and what its consumers still need. Copy no stale instructions into a new phase. Preserve task IDs and completion evidence according to the current mutation rules. Handle a change to a decision with no task edits too.

Use the [comparison example](../technical.md#fresh-worker-exercise). Move the benchmark earlier. Replace the dependency on live consolidation with a matched prototype. Keep the previous reason in history and the new reason and input in the active phase. Cover a later correction that narrows the cost cap, a finding during execution, and a no-code planning handoff. Keep sensitive context local to its authorized destination.

Reuse the existing ledger applicability and supersession rules. Keep immutable evidence intact. Pending notes can disappear when work finishes, so durable decisions must survive removal of the note. Test a concurrent edit or stale preview, a pending publication and an interrupted handoff. A failed save must retain the recoverable work and the previously accepted decision. No rewrite of unrelated phases or new user confirmation for a routine change.

See [release ownership and shared files](../pr-opening.md) before editing. Keep validation with the change that delivers the behavior.

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
