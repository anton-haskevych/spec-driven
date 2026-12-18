---
needs: []
pr: D
---

# Phase 4g · Verify Codex helper ancestry during crew close-out

**Goal:** Let ordinary crew tick verify completed workers whose helpers have different session identifiers in Codex list and detail responses.

**Outcome:** A published handoff frees its lane once shutdown is verified, even after helpers unload. A genuinely uncertain assignment stays protected.

**Files to touch:**
- Start with `skills/spec/tools/runtime/codex/worker-shutdown.ts`, `worker-activity.ts` and `decode.ts`.
- Extend the existing shutdown and ordinary crew tests where the observed cases differ from their fixtures.

## Implementation guidance

On 2.94.2, both original turns completed. The phase 2 worker had ten helpers and 4b had five. Every descendant list row used the helper's own ID as its session ID. Individual reads used the worker's ID for six idle helpers and the helper's own ID for nine unloaded helpers. The direct parent, spawn source, checkout and worker history agreed. Tick held both lanes at the first helper.

Use the original assignment, recorded spawns, complete descendant inventory and independent helper details to establish ancestry. Cover idle and unloaded helpers together, including the observed session ID differences. Retain the [completion and recovery rules](../technical.md#completion-and-recovery). Exercise changed parentage, unrelated identity, active work, incomplete history and changes during inspection. Confirm repeated ticks protect newer assignments.

Work in D from the published 4b implementation already on main and the spec branch. Keep the original B and C assignments intact. Use disposable fixtures for implementation tests. The overseer verifies real close-out through ordinary crew commands. No manual cleanup, new release or live CRM work.

## Deliverables

Board task `4g.1` covers the fix and regression tests. Include the evidence for accepted handoffs and preserved holds in the worker handoff.
