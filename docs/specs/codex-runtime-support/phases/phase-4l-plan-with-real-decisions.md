---
needs: []
pr: I
---

# Phase 4l — Keep genuine planning decisions in one session

**Goal:** Move from prep through create and the requested fresh review without repetitive approvals.

**Outcome:** The user confirms the brief and settles material design choices once per proposal. Routine delivery does not restart the invitation.

**Files to touch:**

- `prep.md`, `create.md`, `tools/runtime/codex/{planning-entry,planning-decisions,planning-request,planning-publication,planning-review,plan-apply}.ts` and corresponding author and invitation paths.

## Implementation guidance

Compare both brief stops and the later create design and flow checks. Preserve the user’s choice to proceed to create or stop after research. Bind the approved content and current actor. Coordinate capture with 4j, board application with 2v and the fresh reviewer boundary with 4k.

Follow the [worker contract](../design.md#one-session-worker-contract) and [CP1 proof requirements](../workflow-parity.md#confirmation-parity). Start with a registered regression through the highest permitted real caller. Keep [installed group I acceptance](../pr-opening.md#installed-acceptance-by-group) separate.

## Deliverables

- [x] Verify the brief stop before research, natural correction and assent, genuine design and flow decisions, then same-session creation. Preserve explicit changes and pause. Never ask for a copied digest.
- [x] Test permitted file and joined delivery, local limits, one review offer and one fresh independent launch when selected. Avoid an invitation, publication and reinvitation loop. Recover a lost acknowledgement and refuse drift.
