---
needs: [4c]
pr: C
---

# Phase 4d · Scope claim and worker reads to the decision

**Goal:** Make the claim decision with the relevant plan and competing work instead of constructing the project display.

**Outcome:** Ordinary worker reads avoid unrelated histories and claims avoid building the project display while preserving the same ownership decisions.

**Files to touch:** Start under `skills/spec/tools/`.

- `commands/claim.ts`
- `claims/rules.ts`
- `claims/held.ts`
- `plan/read-plans.ts`
- `plan/state-source.ts`
- `board/joined-activity.ts`
- `board/activity.ts`
- `workspaces/views.ts`
- `runtime/codex/{ordinary-crew,native-crew}.ts`, `commands/{context,doctor}.ts` and `graph/nodes.ts`

## Implementation guidance

Use the verified plan inputs from [4c](phase-4c-reuse-verified-startup-work.md). Extract the claim reader from the command. For a joined phase, load the effective plan and worktree list once. Derive layout and competing activity using pushed task evidence, PR stage and branch paths. Reuse the claim rules, liveness checks, exact reservation match and remote arbitration. Leave graph rendering, backlog and unrelated dirty counts out of the decision.

Separate verifying the calling worker from enumerating all other workers. Looking up one assigned worker's gate text must not scan unrelated conversation histories. Keep the wider inventory where a decision actually depends on it, such as shared capacity or a competing owner. Reuse one graph for context and doctor within a read. Do not cache ownership across operations.

Retain the workspace comparison for file plans. Reject missing or unreadable joined data instead of falling back to frozen checkboxes. Preserve transfer history, retired phases, pending pushes, late claims, offline behavior, independent execution and shared slot accounting.

Compare scoped and full reads on the same snapshots, with independent expectations for available, held, unknown, stale, active elsewhere and open PR cases. Exercise a competing file-backed checkout and queued edits. Separate shared snapshot loading and local assembly from end-to-end command time. The [component measurements](../research/phase-4/2026-12-17-startup-and-feedback-recon.md#component-comparisons) are reference points only.

Exercise a claim with an unrelated worker in a different repository. Check which readers ran and that a genuinely competing claim still blocks. The [worker replay](../research/phase-4/2026-12-17-worker-brief-and-recovery.md) shows why reducing visible output alone misses this cost.

Use the [Phase 4 contract](../implementation-reference.md#admission-and-pickup) and [approved design](phase-4-parallel-worker-startup.md). Group C keeps the existing lane and handoff rules.

## Deliverables

The board holds task `4.5` in phase `4d`. Record it through `phase tick overseer-delivery 4d 4.5` after verifying the work.
