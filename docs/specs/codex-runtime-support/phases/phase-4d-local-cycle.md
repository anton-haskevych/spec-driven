---
needs: [4c]
pr: L
---

# Phase 4d — Continue an existing spec in a fresh local session

**Goal:** Connect execution, update, local handoff and independent pickup on an existing spec.

**Outcome:** Each fresh session starts in the right checkout with the verified plugin, the previous session’s lessons and the next unfinished task.

**Files to touch:**

- `execute.md`, `resume.md`, `update.md`, `handoff.md`, `installed-local-cycle.md`, `tools/launch/`, `tools/runtime/codex/`
- Focused tests under `skills/spec/tools/tests/` and installed checks in [the release plan](../pr-opening.md).

## Implementation guidance

Limit launches to the verified isolated checkout. Reuse the native entry and check the actual successor's request, candidate and cwd. Serialize changes of session so the outgoing writer ends before the successor writes. If launch is uncertain, reconcile before retrying. Reserve shared placement and general routing for 3 and 3a. Phase 4b reuses this transition for an independent review after planning.

## Deliverables

- [x] Implement the local next-chunk transition without board allocation or concurrent writers. Refuse a busy checkout and reconcile uncertain launches before retrying.
- [x] Run an existing spec through execute with recon, preflight, the execution council, tests and progress, then update and hand off locally. Verify the independent successor loads the intended installed revision, stops at Stage A and recovers the exact phase after separate confirmation.
- [x] Verify local commits, durable learning, in-flight pickup, parked work and truthful close reporting after interruption. Check the original clone, remote board and claims remain unchanged.
