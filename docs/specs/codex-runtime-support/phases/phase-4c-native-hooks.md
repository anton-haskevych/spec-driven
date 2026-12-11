---
needs: [4]
pr: K
---

# Phase 4c — Deliver automatic feedback on edits

**Goal:** Map native events onto the existing checks with the right session and paths.

**Outcome:** Get relevant lessons before edits and actionable validation afterwards, without repeated warnings in unrelated chats.

**Files to touch:**

- `.codex-plugin/plugin.json`, `hooks/hooks.json`, `tools/hooks/`, `tools/runtime/codex/candidate.ts`, `tools/core/session-state.ts`
- Focused tests under `skills/spec/tools/tests/` and installed checks in [the release plan](../pr-opening.md).

## Implementation guidance

Account for default discovery of the existing Claude hooks. Use one explicit Codex registration and fingerprint the actual hook files. Distinguish scoped lesson and plan checks from the lightweight unsaved-doc warning. Keep personal bridge guards independent.

## Deliverables

- [x] Map native thread, parent and tool events to session state. Bound and deduplicate recall. Keep plan-change notices, context-budget guidance and unsaved-work detection, including ordinary edits to spec documents.
- [x] Handle add, edit, delete, rename, multi-file and malformed patches. Exercise recall before edits and model-visible validation and correction afterwards. Keep Stop distinct from handoff and session end.
- [x] Prove trust, re-review and actual invocation after install in a new session. Test untrusted and missing hooks, explicit fallback checks, duplicate prevention, scoped cleanup and unchanged Claude behavior.

Verified locally in the [combined installed checks](../research/phase-2b/2026-12-11-installed-observation-and-feedback.md).
