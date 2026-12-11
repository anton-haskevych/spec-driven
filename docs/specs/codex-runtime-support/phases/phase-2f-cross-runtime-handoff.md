---
needs: [2e, 4d]
pr: P
---

# Phase 2f — Continue a spec in either tool

**Goal:** Connect execution on existing specs to the shared state in the normal repository.

**Outcome:** Switch tools between chunks of an existing spec without copying prompts. Know when the work is safely on origin.

**Files to touch:**

- `SKILL.md`, `tools/runtime/workflow-capabilities.ts`, `tools/commands/{context,close-check,push,publish-docs,sync-main,resolve-docs,merge-back}.ts`, `tools/close/`, `tools/publish/`, interactive mode files
- Focused tests under `skills/spec/tools/tests/` and installed checks in [the release plan](../pr-opening.md).

## Implementation guidance

Use the existing spec, ledger, in-flight note and shared record for continuity. Re-read the current plan and claim before resuming. Keep the existing approval, owner, ship, docs location and remote safety rules. General next-session routing belongs to 3a.

## Deliverables

- [ ] Enable status, resume, execute, update and handoff on the shared path with registration, inference, owner filtering, placement, guarded edits, hooks, durable progress and pickup. Keep explicit restricted use available.
- [ ] Bind sync, conflict resolution, scoped publication, merge-back, close check, release and safe cleanup. Preserve evidence of local-only work, failed sends, pending board data and outstanding ownership across interruptions.
- [ ] Exercise Claude → Codex → Claude and the reverse in installed fresh sessions on disposable repos. Include file and joined plans, both docs policies, simultaneous work on different phases, interrupted handoff and retry. Verify no duplicate work, hidden writes or accidental merge.
