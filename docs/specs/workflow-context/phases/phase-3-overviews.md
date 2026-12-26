# Phase 3 — Put the job first in every mode

**Goal:** Give all twelve mode guides a canonical opening overview.

**Outcome:** An agent can see its job, required order and stopping point before reading the detailed procedure.

**Files to touch:**
- skills/spec/{idea,prep,create,review,resume,execute,update,handoff,babysit,oversee-crew,status,list}.md
- skills/spec/tools/tests/{skill-wiring,workflow-parity}.test.ts

## Implementation guidance

Use the coverage table in technical.md. Rewrite existing introductory text where possible. Use the same opening heading and plain paragraphs so E can select them directly. Keep one source per mode, including direct and alias entry. Never turn examples into approvals.

Test the first readable section for the review sequence and the author exception. Confirm execution's code council is distinct from the spec review. Preserve the difference between orientation and execution, plus the difference between creation and revision. An overview should be useful if a session reads only the opening. Verify the full procedure remains accessible.

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
