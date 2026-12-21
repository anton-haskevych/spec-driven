---
---

# Phase 4 · Validate edited files together

**Goal**  Give a planning agent all file corrections in one ordinary check.

**Outcome:** One batch reports the same file issues with fewer launches and shared reads. Moderate risk at path and joined-plan boundaries.

**Files to touch**  Start under `skills/spec/tools/` unless the path begins with `skills/`. `commands/{doctor,doctor-file}.ts`, `hooks/{spec-file-check,codex,managed-feedback-render}.ts`, `runtime/codex/verify-session.ts`, `tests/{doctor-file.test,ordinary-planning,codex-hooks.test,managed-feedback.test}.ts` and `skills/spec/{native-entry,SKILL}.md`.

## Implementation guidance

Use [contract 4](../technical.md#4-validate-a-change-set-once) and the [fixture map](../research/2026-12-20-craft-command-families.md). Start with a valid guide, two phase files and one invalid path. Extend to the original authoring workflow with a research note, a moved file and a frozen plan. Verify results against expected issues, including files with no content-specific checks.

For task 4.4 use the packaged planning fixture via `tests/pilot-workspace.git.test.ts` and the ordinary Claude doctor route. A missing file is an explicit batch issue. A hook reporting an intentional move or deletion keeps its own semantics. Reuse validation inputs only for this invocation.

Do not change what a valid file means. Count launches, graph reads, caller observations and upstream requests. Compare one batch against the same paths on the same revision. Check hooks still report errors on both hosts. The explicit batch must work without hooks.

## Deliverables

The tasks are on the board: `phase tick fast-reliable-commands 4 <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

Phases 1 and 2 share the ordinary planning test or instructions. Reconcile their edits before changing the batch caller. Preserve restricted pilot grammar and any checks requiring full session coverage.

Use the [project gates](../../_playbook/gates.md) and [release checklist](../pr-opening.md). Keep the timing evidence separate from the functional assertions.
