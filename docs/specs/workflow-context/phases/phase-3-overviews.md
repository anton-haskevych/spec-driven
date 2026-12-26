# Phase 3 — Put the job first in every mode

**Goal:** Give all twelve mode guides a canonical opening overview.

**Outcome:** An agent can see its job, required order and stopping point before reading the detailed procedure.

**Files to touch:**
- skills/spec/{idea,prep,create,review,resume,execute,update,handoff,babysit,oversee-crew,status,list}.md
- skills/spec/{SKILL,native-entry}.md and skills/spec/tools/tests/{skill-wiring,skill-startup,workflow-parity,codex-entry}.test.ts
- skills/spec/tools/runtime/codex/personas.ts for the sender and independent lead wording

## Implementation guidance

Use the coverage table in technical.md. Rewrite existing introductory text where possible. Use the same opening heading and plain paragraphs so E can select them directly. Keep one source per mode, including direct and alias entry. Never turn examples into approvals.

Test the first readable section for the review sequence and the author exception. Confirm execution's code council is distinct from the spec review. Preserve the difference between orientation and execution, plus the difference between creation and revision. An overview should be useful if a session reads only the opening. Verify the full procedure remains accessible.

Check same-chat transitions from the user's original input. Include confirmed resume versus context-only, a bare name resolved to critique or prep, and a top ready review row with valid and invalid project overrides. Keep the author's launch exception separate from the independent lead's job. State the rotation, failed transfer and explicit handoff branches before optional crew details.

In execute, branch on verified limited work and evidence-only tasks before describing the code loop. A merge-back-only brief still permits its recovery and handoff. A worker must not infer a new implementation assignment from the overview.

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
