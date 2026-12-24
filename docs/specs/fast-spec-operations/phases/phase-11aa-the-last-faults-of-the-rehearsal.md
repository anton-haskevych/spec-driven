---
needs: [10a, 11a]
pr: F
---

# Phase 11aa — The last faults of the rehearsal

**Goal:** What the last rehearsal still found in cleaning up, saving edits and pushing no longer happens.

**Outcome:** no file of yours is deleted with a build folder, no password leaves with a copy, and no line promises something untrue. Low risk: a few rules get more careful.

**Files to touch** (under `skills/spec/tools/`):
- `workspaces/made-again-rules.ts`, `publish/branch-rules.ts`, `sessions/secret-rules.ts`, `publish/push-commit.ts`

## Implementation guidance

The rehearsal of `0fdaeffe` called the release safe for the projects on this Mac and listed these faults. The scripts are in `.git/evidence/fast-spec-operations/move-rehearsal/release-5/` in the main checkout. Read `env.zsh` there first. Reproduce each fault before you fix it, in a sandbox of your own.

Neither you nor any helper you start runs this branch's tools without HOME and SPEC_HUB in a sandbox, not even to look. Write that into every helper's brief.

Phase 12aa separates unreleased code from the real hub in group G at the same time. Stay out of `hub/`.

Keep it small: one unit per fault, no new council. This and 12aa are the last phases before the final PR.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
