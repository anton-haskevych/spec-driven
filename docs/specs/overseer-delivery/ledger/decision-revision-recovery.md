---
kind: decision
applies-to: [phase 2, 3]
created: 2026-12-16T22:17:54-08:00
---

# Confirm each authoritative save before continuing

Bind apply to the preview’s resolved task identities, inputs and document versions. Preserve open gates at their new locations. Confirm the board tip without queued overlays and compare scoped file changes against the expected content. A transfer across stores keeps its destination held until the original obligation moves.

Resume only the missing steps after interruption. Readiness must see pending work as conditional. See [findings 9–11](../reviews/2026-12-16-ordinary-crew-startup.md).

## Phase 2 implementation

For a mixed change, retain the destination in unpublished Git objects until one atomic push can both release it and retire the source. The document branch and the board each have an expected parent. If the remote cannot update both refs together, leave the transfer unconfirmed. A fresh session can use the original preview to verify the revision on origin and fast-forward a lagging checkout. A competing edit requires a new preview.

The board stores a revision digest on each affected spec. The reader recognizes revision metadata before ordinary writers can update it. File plans keep task IDs, retirement history and order in `revision.json`. Readiness should use the effective state and the same order as `board/lanes.ts`. A task with a pending push cannot unlock a dependent phase.

Keep the live readiness answer outside both the revision digest and the comparison against current inputs. A free slot can disappear between preview and apply without changing the proposed transfer. An assignment change still invalidates the checked inputs. Validate publication against the source plan and evaluate task and question targets against the proposed plan. The [transfer test](../../../../skills/spec/tools/tests/plan-revision.test.ts) covers a deployment wait redirected onto its own release.
