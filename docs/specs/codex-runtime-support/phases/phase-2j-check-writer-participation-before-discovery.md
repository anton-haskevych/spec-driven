---
needs: [2d, 4d]
pr: P
---

# Phase 2j — Check writer participation before discovery

**Goal:** Check writer participation before discovery.

**Outcome:** A forbidden host is never invoked by a writer check or recovery attempt.

**Files to touch:**

- `tools/runtime/codex/writer-pair.ts`, `tools/runtime/codex/writer-host.ts`, `tools/runtime/claude/installation.ts` and their focused tests.

## December 13 corrective prerequisite

[Exclusive writer decision](../ledger/decision-exclusive-crew-writers.md). Support the named disposable joined crew through actual controller registration, worker progress, handoff, restart and cleanup. Keep the paired rules for mixed projects and hold incomplete evidence. See the [caller map](../code-map.md#2j-exclusive-project) and [private handoff](../in-flight/phase-2j.md).

## Implementation guidance

Reuse the current participation evidence. Preserve mandatory mixed-writer verification and one-time restart. Do not infer exclusive scope from a caller flag.

Follow the [one-session worker contract](../design.md#one-session-worker-contract). Use focused tests for this outcome and record any deferred [installed checks](../pr-opening.md#installed-acceptance-by-group).

## Deliverables

- [x] Resolve participation before installation reads. Hold a required unavailable source without invoking a CLI or SDK.
- [x] Use recording runners to check initialization, refresh, retry and cleanup. A genuinely isolated case still needs positive authority.
- [x] Verify exclusive project admission and the exact coexisting package through the named private crew command. Keep the original controller and scoped floor through assigned progress, handoff, command restart, refill and cleanup. Installed acceptance stays in phase 6.
