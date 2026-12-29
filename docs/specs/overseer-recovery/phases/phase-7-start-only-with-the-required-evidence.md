---
needs: [6]
same-files-as: [2]
pr: F
why: {"6":"Preview and launch need the same observations without importing the executor."}
work: code
code: true
---

# Phase 7 · Start only with the required evidence

**Goal:** Keep one decision for readiness while requiring stronger evidence at dispatch.

**Outcome:** A dependent worker starts with the right code, approval and owner while independent phases remain eligible.

**Files to touch:**

Start under `skills/spec/tools/` unless the path names a repository file. core/{phase-edges,spec-completion}.ts, graph/{nodes,needed-work}.ts, ready/{refs,ready-set,build-order}.ts, crew/{pick,claim-for-worker,prepare-cloud-branch}.ts, commands/crew/{start-check,second-look,tick-selection,cloud-steps}.ts and tests/{ready,launch-worker}.test.ts.

## Implementation guidance

Keep initialPicks and selectWork as shared entry paths. Extract data acquisition and rendering from decisions. Carry the reason, relevant facts and what has to be established next. Preview must explain the launch decision without authorizing it. Refresh the inputs that can change that decision at placement and claim. Reject changes to ownership or prerequisites and let unrelated board movement pass.

Distinguish logical completion, merge to the required branch, deployed evidence, pending approvals and file conflicts. Preserve the existing meaning of a plain whole-spec wait. A closed or abandoned spec is insufficient deployment evidence. Check required phases, explicit ranges and whole specs, including a check that must stay open after code delivery. Exercise active and closed producers containing only retired code and optional checks or asks. No qualifying producer is no proof of a merge or deployment. Check that the consumer stays undispatched while a plain completion wait keeps its established answer. Reuse phase 2’s shared-layout decision before dispatch.

Use two dependent specs. Permit a logic-only consumer after its condition holds. Keep the code consumer waiting until the producer is merged and present in the checkout. Exercise a reused independent branch, a reopened producer after selection, a duplicate claim and a real deployment wait. Preserve cloud capacity, named assignments and review holds.

## Deliverables

The tasks are on the board: `phase tick overseer-recovery 7 <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

Apply the [shared architecture and enforcement rules](../architecture.md) to this change. Preserve the [original recovery contract](../technical.md). Record the removed path, the surviving owner and the failure the caller test catches.
