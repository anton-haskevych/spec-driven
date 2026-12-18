---
needs: [4c]
pr: C
---

# Phase 4d · Scope claim reads to the assigned work

**Goal:** Make the claim decision with the relevant plan and competing work instead of constructing the project display.

**Outcome:** Joined claims avoid building the whole board and reach the same ownership decisions as the full reader. File plans retain their existing checks.

**Files to touch:** Start under `skills/spec/tools/`.

- `commands/claim.ts`
- `claims/rules.ts`
- `claims/held.ts`
- `plan/read-plans.ts`
- `plan/state-source.ts`
- `board/joined-activity.ts`
- `board/activity.ts`
- `workspaces/views.ts`

## Implementation guidance

Use the verified plan inputs from [4c](phase-4c-reuse-verified-startup-work.md). Extract the claim reader from the command. For a joined phase, load the effective plan and worktree list once. Derive layout and competing activity using pushed task evidence, PR stage and branch paths. Reuse the claim rules, liveness checks, exact reservation match and remote arbitration. Leave graph rendering, backlog and unrelated dirty counts out of the decision.

Retain the workspace comparison for file plans. Reject missing or unreadable joined data instead of falling back to frozen checkboxes. Preserve transfer history, retired phases, pending pushes, late claims, offline behavior, independent execution and shared slot accounting.

Compare scoped and full reads on the same snapshots, with independent expectations for available, held, unknown, stale, active elsewhere and open PR cases. Exercise a competing file-backed checkout and queued edits. Separate shared snapshot loading and local assembly from end-to-end command time. The [component measurements](../research/phase-4/2026-12-17-startup-and-feedback-recon.md#component-comparisons) are reference points only.

Use the [Phase 4 contract](../technical.md#admission-and-pickup) and [approved design](phase-4-parallel-worker-startup.md). Group C keeps the existing lane and handoff rules.

## Deliverables

The board holds task `4.5` in phase `4d`. Record it through `phase tick overseer-delivery 4d 4.5` after verifying the work.
