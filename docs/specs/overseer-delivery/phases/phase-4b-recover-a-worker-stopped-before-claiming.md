---
needs: [4a]
pr: C
---

# Phase 4b · Recover a worker stopped before claiming

**Goal:** Distinguish a worker stopped before pickup from one that may already have changed something.

**Outcome:** The overseer safely replaces a verified failed start once, even after interruption, and preserves ambiguous attempts and unrelated work.

**Files to touch:** Start under `skills/spec/tools/`.

- `crew/ordinary-picks.ts`
- `crew/background-admission.ts`
- `crew/close-out.ts`
- `crew/close-out-run.ts`
- `crew/tick-step.ts`
- `commands/crew/tick-close.ts`
- `runtime/codex/native-crew.ts`
- `runtime/claude/crew.ts`

## Implementation guidance

Use [4a](phase-4a-start-independent-workers-together.md)'s verified identity for the whole attempt. Tie startup evidence to the launch key. Match the recorded checkout, exact terminal attempt, settled processes and descendants, branch, HEAD, unchanged work and local and remote ownership. Establish that the failure preceded any claim attempt or other effect. A clean tree and absent claim also fit work that was claimed and released.

Record which attempt is retiring before archive. Recheck the host result, remove only matching ownership and reconcile the run entry. Keep the target protected until retirement is confirmed. Feed eligible work back through normal selection and capacity checks. Hold uncertain sends, incomplete history, a different turn or a prior claim. Never send a second turn to the original Codex worker.

Replay the 2.93.6 refusal in a disposable project. Interrupt before and after archive, reservation removal and run update. Restart and repeat ticks. Only one replacement may claim inventory 1a. Keep hosting 8b and unrelated work intact. Leave any live follow-through to the [release procedure](../pr-opening.md).

Use the [Phase 4 contract](../technical.md#completion-and-recovery) and [approved design](phase-4-parallel-worker-startup.md). Group C keeps the existing lane and handoff rules.

## Deliverables

The board holds task `4.3` in phase `4b`. Record it through `phase tick overseer-delivery 4b 4.3` after verifying the work.
