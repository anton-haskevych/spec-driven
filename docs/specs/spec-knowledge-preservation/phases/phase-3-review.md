---
work: code
code: true
---

# Phase 3 · Check every phase as a fresh worker

**Goal:** Extend the integration architect's all-phase review to test the meaning and availability of the information supplied.

**Outcome:** The existing review panel catches a plan that looks complete but leaves a worker guessing.

**Files to touch** (relative to `skills/spec/`)

- `review.md`, `references/specialists.md` and the existing integration architect binding
- `tools/context/overview.ts`, `tools/runtime/codex/personas.ts` only if required by the current delivery path
- `tools/tests/{codex-review,skill-hook-wiring,workflow-parity}.test.ts` and the phase 2 example

## Implementation guidance

Use the current whole-spec council first, apply verified corrections and refresh the live task data and phase sources. The integration architect already checks task kinds and waits across the plan. Supply the corresponding phase files and necessary sections for every phase, including later phases and folder supplements. Preserve the project reviewer override, read-only scope, existing report format, number of reviewers and capacity rules. Do not rely on the shared first-open-phase prompt.

Have the architect identify the outcome, inputs, scope, applicable constraint, decision criteria and handoff for each consequential decision. A finding must explain the plausible wrong action and cite the missing or conflicting source. No mandatory extra report or filled checklist. If a source is missing, distinguish incomplete coverage from a verified omission. A reviewer cannot recover a conversation-only fact without independent evidence.

Run the [negative and positive cases](../technical.md#fresh-worker-exercise) without showing the reviewer which fact was removed. Include a later phase with a valid task label, vague wording and a scoped cost limit recoverable only from the supplied design. Expect a specific finding. A terse but sufficient phase should pass. Confirm that the lead applies only supported corrections, refreshes any affected tasks and records unknowns without establishing new approvals.

See [release ownership and shared files](../pr-opening.md) before editing. Keep validation with the change that delivers the behavior.

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
