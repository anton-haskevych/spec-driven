---
needs: []
pr: P
---

# Phase 2s — Complete a scoped file or joined handoff

**Goal:** Carry one handoff request through each permitted step.

**Outcome:** The worker saves the note, commits, sends where authorized and releases only after verified close checks, without separate replies.

**Files to touch:**

- `handoff.md`, `tools/runtime/codex/{managed-invocation,native-handoff,native-joined-handoff,coordination-request,phase-handoff,phase-note,phase-note-reconcile,phase-publication,release-decision}.ts` and `tools/runtime/claude/{managed-request,handoff-authority-question}.ts`.

## Implementation guidance

Compare handoff §§3–4 on both baselines. Reuse the scoped crew completion logic wherever shared. Preserve distinct operations and receipts even when one instruction covers them. Follow both docs destinations and both storage forms. Lane integration belongs to 2t.

Follow the [worker contract](../design.md#one-session-worker-contract) and [CP1 proof requirements](../workflow-parity.md#confirmation-parity). Start with a registered regression through the highest permitted real caller. Keep [installed group P acceptance](../pr-opening.md#installed-acceptance-by-group) separate.

## Deliverables

- [x] Verify the actual note, scoped commit, permitted publication, queue, close verdict and exact release including registration and mirror. Check actor and destination readback. A local-only pilot stops at local handoff. — research/phase-2s/2026-12-13-handoff-results.md
- [x] Keep conflicts and changed destinations for a real decision. Exercise rejection, lost note or send response, interrupted release and later recovery. Retain unresolved claims, read back first and never resend an uncertain effect. — research/phase-2s/2026-12-13-handoff-results.md
