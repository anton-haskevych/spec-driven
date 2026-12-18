---
needs: [4a]
pr: C
---

# Phase 4c · Reuse verified startup work

**Goal:** Give the worker a complete, current brief and avoid repeating setup it can already verify.

**Outcome:** Each worker receives its full brief once and avoids repeated enrollment and publication while respecting project gates and Git hooks.

**Files to touch:** Start under `skills/spec/tools/`.

- `commands/context.ts`
- `context/packs.ts`
- `commands/join.ts`
- `commands/crew/spec-branch.ts`
- `commands/claim-push.ts`
- `commands/push.ts`
- `runtime/codex/ordinary-crew.ts`
- `launch/place-for-launch.ts`

## Implementation guidance

Build on [4a](phase-4a-start-independent-workers-together.md)'s verified pickup. Recover cut output from the original result. Link stable supporting documents when safe and read them in full. Keep effective board tasks, questions, pending changes and handoffs available. Refresh on changed inputs, including a merge, ownership change or new answer.

Recheck placement and project prerequisites before the claim where required. Reuse enrollment only when published settings, complete writable plan and default-branch banner agree. Exercise missing banner repair, stale or offline placement and board-wide startup. Separate local claim, remote mirror and branch publication. A best-effort save skips hooks. Skip a repeat only with the correct ref, unchanged commit, hooks and PR policy satisfied. Keep lane merge-back and draft versus ready PR behavior.

Align the agent instructions in `skills/spec/execute.md` and `skills/spec/native-entry.md` with the actual results. Compare both host paths against the [five-command trace](../research/phase-4/2026-12-17-startup-and-feedback-recon.md#worker-costs). Report command time, elapsed time and remote calls separately. Skipping a required check is a regression.

Use the [Phase 4 contract](../technical.md#admission-and-pickup) and [approved design](phase-4-parallel-worker-startup.md). Group C keeps the existing lane and handoff rules.

## Deliverables

The board holds task `4.4` in phase `4c`. Record it through `phase tick overseer-delivery 4c 4.4` after verifying the work.
