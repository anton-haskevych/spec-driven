---
work: code
code: true
---

# Phase 3 — Prevent concurrent writers from colliding on main

**Goal:** Prevent local document and field writers from starting competing updates from the same tip.

**Outcome:** Two sessions can publish different plans without making each other start over. A slow write must not hold up unrelated destinations.

**Files to touch:**
- `skills/spec/tools/publish/save.ts`
- `skills/spec/tools/publish/save-send.ts`
- `skills/spec/tools/publish/publish.ts`
- `skills/spec/tools/publish/save-attempt.ts`
- `skills/spec/tools/core/land-on-main.ts`
- `skills/spec/tools/core/remote-push.ts`
- `skills/spec/tools/plan/lane-delivery.ts`
- `skills/spec/tools/close/finish.ts`
- `skills/spec/tools/hub/lease.ts`
- `skills/spec/tools/tests/save-send.test.ts`
- `skills/spec/tools/tests/close-finish.test.ts`

## Implementation guidance

Use [the destination rule](../technical.md#coordinating-main). Prepare independent work concurrently. Give the final read, build and conditional update one owner for the destination across both hosts. Include field edits and lane publication. Keep board writes, claims and ordinary feature pushes independent. Preserve expected-tip checks for other machines.

Share classification of Git replies. Reconcile ambiguity against the original proposal. A policy refusal ends that attempt. A stale destination can be recomputed without starting the entire handoff over. Keep any remaining catch-up visible and report the current outcome once.

**Regression.** In an existing fake-remote fixture interleave a named save and an unrelated field edit from the same base. Both changes must land with one successful write each, no local stale-tip rejection and no repeated hook. Feed known server race replies and a genuine policy rejection through the shared classifier as cases of the same check.

## Deliverables

The tasks are on the board: `phase tick fast-and-reliable-workflow 3 <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
