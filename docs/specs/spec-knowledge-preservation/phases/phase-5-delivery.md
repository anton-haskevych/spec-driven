---
work: code
code: true
---

# Phase 5 · Deliver the relevant knowledge to each worker

**Goal:** The paragraph with the reasons reaches the worker whole.

**Outcome:** Manual, resumed and assigned workers can make the same informed decision without opening the original conversation.

**Files to touch** (relative to `skills/spec/`)

- `tools/context/phase-block.ts` and the brief writers under `tools/crew/`, only where they really cut a phase
- Their existing tests, such as `tools/tests/context-limits.test.ts`

## Implementation guidance

Phase 2 puts the reason, the limits, the evidence and what would change the decision into the first paragraph of *Implementation guidance*. A long phase is cut for display, at 8,000 characters in an ordinary pack. When the goal and the file list before that paragraph are long, the cut can take the very part a worker needs to decide.

First look which of the four paths really cut a phase: execute, resume, local brief, cloud brief. Change only those. Keep the paragraph and its links whole within the room there is, and leave the existing hint about where to read the rest. If no path can lose the paragraph, say so, keep the test and finish.

Test one overlong phase on each path. Existing recovery, permissions and assignments stay as they are.

**Left out:** choosing research by importance, checking sources again on resume, exercises with live agents on every path.

See [release ownership and shared files](../pr-opening.md) before editing. Keep validation with the change that delivers the behavior.

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
