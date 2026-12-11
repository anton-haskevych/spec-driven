---
needs: [2a]
pr: H
---

# Phase 4 — Bind the shared skills to Codex

**Goal:** Translate invocation and tool mechanics once at the native entry.

**Outcome:** Use familiar requests and project conventions without pasting setup instructions. Ordinary chats stay quiet.

**Files to touch:**

- `SKILL.md`, `native-entry.md`, `capabilities.md`, `tools/runtime/workflow-capabilities.ts`, `skills/spec-*/SKILL.md`, `tools/context/`
- Focused tests under `skills/spec/tools/tests/` and installed checks in [the release plan](../pr-opening.md).

## Implementation guidance

Keep a single parser and workflow. Resolve the real request and loaded assets before any command. Extend the existing capability checks by operation, including automatic steps and generated suggestions. Provide separate bindings for planning, review and hooks so 4a, 4b and 4c can proceed independently. Keep the explicit Claude interpolation path.

## Deliverables

- [x] Bind aliases, actual arguments, phase hints, taxonomy, project guidance, playbooks and ledger references through the packaged entry, with existing override precedence.
- [x] Support named resume, status, execute, update and handoff with existing stop and approval rules. Isolate host-specific instructions from workflow policy. Reject unsupported actions before side effects.
- [x] Exercise installed aliases, missing assets, ambiguous requests and an ordinary session on both hosts. Verify no raw dispatcher fallback, default Claude identity, unsolicited project context or extra discovery in plain chats.
