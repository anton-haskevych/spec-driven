---
needs: [3i, 3k]
pr: T
---

# Phase 3l — Own a background PR babysitter

**Goal:** Own a background PR babysitter.

**Outcome:** A held babysitter keeps its own slot and can be recovered after restart.

**Files to touch:**

- `tools/runtime/codex/worker-start.ts`, `tools/runtime/codex/crew-registry-capacity.ts`, `tools/crew/held-pr-close-out.ts` and their focused tests.

## Implementation guidance

Extend execute-only target handling without weakening the existing PR hold. Use the multi-worker registry from 3i.

Follow the [one-session worker contract](../design.md#one-session-worker-contract). Use focused tests for this outcome and record any deferred [installed checks](../pr-opening.md#installed-acceptance-by-group).

## Deliverables

- [x] Bind the existing PR tree, group, exact head and hold to a separate babysitter reservation. Refuse substitutions.
- [x] Reconnect a held babysitter without freeing the slot. Require independent closure evidence.

[Private caller and remaining installed checks](../research/phase-3l/2026-12-12-held-results.md)
