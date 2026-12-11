---
needs: [3a]
pr: S
---

# Phase 3b — Own and recover background workers

**Goal:** Track exactly which worker, turn and child processes a controller owns.

**Outcome:** Recover a worker after a disconnect without starting a duplicate or stopping a later user session.

**Files to touch:**

- `tools/launch/background.ts`, `tools/runtime/{claude,codex}/`, `tools/crew/{deps,run-state,roster}.ts`, `tools/sessions/{agents,transcript}.ts`
- Focused tests under `skills/spec/tools/tests/` and installed checks in [the release plan](../pr-opening.md).

## Implementation guidance

Persist source, worker, exact turn or generation, target, slot, checkout and release. Preserve older Claude entries and unknown run sections. Control follows the saved handle. A missing thread, disconnected client or interrupt acknowledgement alone cannot release capacity.

## Deliverables

- [ ] Reserve one target and numbered slot atomically before placement or launch. Test simultaneous ticks, retries, lost responses, capacity limits and restart reconciliation without blind relaunch.
- [ ] Implement creation, reconnect, roster, attention, approval and input handling, paginated evidence and verified completion for the owned turn. Preserve Git, publication, handoff and claim checks.
- [ ] Test foreground and yielded child cleanup, exact-turn interruption, archive acknowledgement, failed control and later user continuation on a controlled native worker. Retain uncertain reservations and never control unrelated sessions.
