---
needs: [3b]
pr: T
---

# Phase 3c — Run unattended PRs and crews

**Goal:** Connect owned workers to the existing scheduling and close-out rules.

**Outcome:** Let either tool supervise work and babysit PRs while respecting review holds, capacity and your approval settings.

**Files to touch:**

- `oversee-crew.md`, `babysit.md`, `crew-brief.md`, `tools/commands/crew/`, `tools/crew/`, `tools/pr/`
- Focused tests under `skills/spec/tools/tests/` and installed checks in [the release plan](../pr-opening.md).

## Implementation guidance

Retain the scheduler and completion policy. Reuse 3a PR behavior and 3b worker controls. A controller may handle a mix of compatible persisted workers. Do not choose how to control a worker based on which host resumed the controller.

## Deliverables

- [ ] Bind board-wide and single-spec crews, lane planning, owner filters, worker and babysitter caps, questions, parking, pause, rotation and reconciliation to both adapters.
- [ ] Exercise the full wait, check, tick and close-out flow for success, failure, interrupted work and handoff. Preserve final pre-PR checks and require Git, exact head and released-claim evidence.
- [ ] Run controlled unattended auto and hold scenarios including review requests, deploy waits where configured, duplicate controllers and restart. Verify no unauthorized merge, dropped review or orphaned worker.
