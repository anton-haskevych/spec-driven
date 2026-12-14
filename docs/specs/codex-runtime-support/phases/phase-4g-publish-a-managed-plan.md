---
needs: [4f, 2g, 2h, 2m]
pr: I
---

# Phase 4g — Publish a managed plan

**Goal:** Publish a managed plan.

**Outcome:** A shared plan reaches its authoritative location after approval.

**Files to touch:**

- `tools/runtime/codex/planning-publication-git.ts`, `tools/commands/managed-join.ts` and their focused tests.

## Implementation guidance

Use real board and publication results, including plan version and author identity.

The [private caller checks](../research/phase-4g/2026-12-12-publication-results.md) exercise the file author and new board draft paths. The managed join checks still verify the default ref. Existing file migration remains separate from new board creation. Installed and public gates remain open.

Follow the [one-session worker contract](../design.md#one-session-worker-contract). Use focused tests for this outcome and record any deferred [installed checks](../pr-opening.md#installed-acceptance-by-group).

## Deliverables

- [x] Publish file or joined work through the appropriate existing writer. Never create a competing plan.
- [x] Recover a changed record or interrupted publication without overwriting another author.
