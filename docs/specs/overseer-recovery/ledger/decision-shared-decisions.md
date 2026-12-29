---
kind: decision
applies-to: [phase 3+]
created: 2026-12-28T17:59:54-08:00
---

# Keep the full refactor under overseer recovery

Anton chose to keep card c37 and this spec name for both the original handoff work and the wider architecture effort.
The unit of change is one working user journey. Move its invariants, workflow, adapters and reporting to clear owners.
Remove the old interpretation in the same change and enforce the boundary at edit time where possible and in normal verification.
Preserve the original request, approved scope and evidence across retries. A formatted report cannot authorize a transition.
Keep simulated failure cases beside the behavior they protect. Do not create another spec or a final test-only phase.
See the [architecture](../architecture.md) and [investigation](../research/2026-12-28-wave-2-coordination.md).
