---
needs: [3c, 3a, 3d, 2k, 3ga]
pr: T
---

# Phase 3g — Start one joined Codex crew

**Goal:** Start and recover one native Codex worker for a joined spec through the ordinary entry.

**Outcome:** One controller can start one selected worker on an existing joined spec.

**Files to touch:**

- `tools/codex.ts`, `tools/runtime/codex/{entry,joined-crew,joined-controller,joined-selection,crew-controller-record}.ts` and the [worker and status paths](../code-map.md#existing-files-touched).
- `tools/tests/crew-joined-start-git.ts` registered by `crew-tick.git.test.ts` and the [recorded checks](../research/phase-3g/2026-12-12-joined-start-results.md).

## Implementation guidance

Use [3ga’s verified reservation](phase-3ga-shared-worker-capacity.md) and 3d's exact worker brief. The [configuration correction](../in-flight/phase-3g.md) is already integrated. Reuse it. Bind the ordinary Codex command and alias to a fresh registered controller, the real scheduler and one owned worker. Verify the launch configuration, selected checkout and actual dispatched turn.

A lost acknowledgement must reconnect to the same reservation through 3e. Do not reimplement capacity, worker cleanup or decision policy here. This start can proceed before 3gb is complete. Until its decision route is available, keep an unresolved prompt held and send no answer. Public activation remains subject to the release checks.

Follow the [one-session worker contract](../design.md#one-session-worker-contract). Use focused tests for this outcome and record any deferred [installed checks](../pr-opening.md#installed-acceptance-by-group).

## Deliverables

- [x] Select an eligible phase using ownership, lane, placement and capacity checks. Refuse file-only plans and duplicate controllers.
- [x] Start once through the real worker port. Preserve the same reservation across lost replies.
