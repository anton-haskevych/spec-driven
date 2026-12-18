---
needs: [4a]
pr: C
---

# Phase 4c · Give each worker the context it needs once

**Goal:** Reduce the decisions and repeated reads a worker must make before it can do useful work. Give it as much relevant context as it needs.

**Outcome:** The worker gets its live assignment, relevant constraints and handoff once. Long output, routine refreshes and verified setup no longer force repeated initialization.

**Files to touch:** Start under `skills/spec/tools/`.

- `commands/context.ts`
- `context/packs.ts`
- `commands/join.ts`
- `commands/crew/spec-branch.ts`
- `commands/claim-push.ts`
- `commands/push.ts`
- `runtime/codex/ordinary-crew.ts`
- `launch/place-for-launch.ts`
- `context/{references,phase-block,in-flight,ledger-block,code-map}.ts`, `lessons/recall.ts`
- `tests/context-{limits,joined,rendering,startup}.test.ts`
- In `skills/spec/`, align `native-entry.md`, `resume.md` Stage B, `execute.md` and the worker brief.

## Implementation guidance

Use the [inventory replay](../research/phase-4/2026-12-17-worker-brief-and-recovery.md#what-inventory-needed) and the [delivery contract](../implementation-reference.md#worker-context). Compare what a worker can actually recover before editing. Moving the same blanket reads to another step saves no attention.

- Put the goal, exact live tasks, approval and ownership constraints, project checks, applicable decisions, required handoffs and the next action first. Keep concrete conflict rules such as collector CI ownership versus hosting. Open the relevant reference sections, expanding to the complete source for broad or uncertain changes. Keep the full restricted-worker path where files cannot be read separately.
- Separate local references from effective board notes. Include the worker's own, PR-group and legacy notes and relevant predecessor decisions with queued edits. Prove 8b's handoff stays available to its successor and to dependent Phase 11 without flooding independent 1a. Recover a long task, question or note intact even if a display limit cuts the middle. Both outer tags can survive a cut.
- Use one result for the chosen phase. Reuse unchanged documents across refreshes, rediscover changed inputs and avoid rerunning initialization to retrieve omitted text. Test missing mandatory files, stale plan, changed checkout, new answer, queued edit and later expansion of file scope. Keep actual edit-time lesson recall and all review obligations.
- Resolve project-required startup checks before claiming. Verify placement and enrollment once where current. Fall back to normal setup for stale or offline placement, missing banner, board-wide crews and file plans. Reuse publication only where the commit, destination, hooks and policy match. A claim's best-effort branch save skips hooks. Preserve normal PR and merge-back behavior.

Compare the ordinary caller against the [five-command trace](../research/phase-4/2026-12-17-startup-and-feedback-recon.md#worker-costs). Distinguish relevant material delivered, later reads, redundant commands, remote calls and elapsed time. Remove obsolete checks and instructions in the same change. No hard token target, new model tool, mandatory summary file or persistent context cache.

## Deliverables

Task `4.4` belongs to 4c. The normal worker reaches its first useful test with the necessary context, reviews and authority, without manual repair.
