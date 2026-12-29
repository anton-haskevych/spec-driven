---
needs: []
same-files-as: [3]
pr: D
work: code
code: true
---

# Phase 5 · Enforce module boundaries on every edit

**Goal:** Make the architectural boundaries enforceable as the implementation changes.

**Outcome:** A dependency that brings editing or launching into a pure rule fails the normal checks before it spreads.

**Files to touch:**

Start under `skills/spec/tools/` unless the path names a repository file. plan/revision/{history,priority}.ts, plan/ops/add.ts, plan/docs/spec-doc.ts, cards/{confirmed,spec-card,source-doc}.ts, tests/{runtime-boundaries,host-decisions,contributor-hooks}.test.ts, bunfig.toml, scripts/{phase-tests,contributor-checks}.ts, AGENTS.md and existing project hook registrations.

## Implementation guidance

Follow the [enforcement matrix](../architecture.md#seven-enforcement-commitments). Move preferredGroups away from scheduling, move newTasks away from the phase editor and share SPEC_APP without importing card creation. Prove the circular group is gone. Keep order validation, moved IDs and transfer history. Make future cycles fail in Bun.

Check whether the local per-edit changes in the contributor script, its test and AGENTS.md have landed before implementing. Reuse or port that work without staging unrelated edits. Both development hosts should lint all eligible changed destinations together, including scripts and tests. No autofix. Respect nested repositories, moves, symlinks and hook time budgets. Bound diagnostics, show lint errors first and keep clean edits silent. Cover the tenth path in a mixed edit. For shell edits or unavailable hooks, instruct the editing agent to lint the affected destinations directly after the edit. Test the registered Claude and Codex commands with their respective event shapes. Keep normal verification independent of hook trust.

Use the existing architecture tests for transitive paths and native Bun rules for direct restrictions. Ensure the focused test selector cannot omit architecture checks merely because another test was edited. Add a specific diagnostic and positive and negative coverage for each new restriction. Enforce clean areas immediately. Carry only exact existing exceptions with their removal sites. Do not make runtime installations depend on development packages.

Include the boundary, host and contributor hook checks in the final test set alongside the simulator, including configuration-only changes, an empty selection and an unrelated edited test. Reuse CI’s existing verify step. In `tests/runtime-boundaries.test.ts`, prove a second forbidden call fails inside a file already listed in `IMPURE_RULES`. Identify the allowed violation precisely and remove its exception when healed.

## Deliverables

The tasks are on the board: `phase tick overseer-recovery 5 <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

Apply the [shared architecture and enforcement rules](../architecture.md) to this change. Preserve the [original recovery contract](../technical.md). Record the removed path, the surviving owner and the failure the caller test catches.
