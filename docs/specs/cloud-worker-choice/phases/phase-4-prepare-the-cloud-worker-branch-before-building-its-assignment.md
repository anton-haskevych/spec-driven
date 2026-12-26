---
needs: []
pr: C
---

# Phase 4 · Prepare the cloud worker branch before building its assignment

**Goal:** Give the cloud worker the code and instructions for the same revision, including phases added after the crew started.

**Outcome:** A new phase can start in the cloud without someone first repairing an outdated branch. Moderate effort. A retry must preserve existing work and avoid starting the same worker twice.

**P0 · Highest priority.** Card c28. Ship this fix first as standalone PR C. Start independently of the handoff release and provider changes.

**Files to inspect under `skills/spec/tools/`**

- `commands/crew/crew-workers.ts`, `commands/crew/cloud-objection.ts`, `commands/crew/cloud-steps.ts`
- `crew/actions/launch-cloud.ts`, `crew/prepare-worker.ts`, `crew/cloud-brief.ts`
- `trees/place.ts`, `trees/acquire.ts`, `trees/freshness.ts`, `publish/merge-back.ts`
- `tests/cloud-launch.git.test.ts` and the existing cloud launch fixtures

## Implementation guidance

Reproduce the reported failure in a disposable project. Create the integration branch, then add a completed prerequisite and a new phase on main. The initial check can read the phase from the main checkout while the worker's checkout lacks both the instructions and the earlier work. The actual assignment then fails before the provider starts.

Prepare the worker's own branch against the current integration and default branch tips. Keep [the gated route back to the shared branch](../../oversee-one-spec/ledger/decision-main-reaches-the-spec-branch-through-lanes.md). Preserve unique commits, edits and other workers' claims. If a conflict, stale tip or failed check prevents a safe start, explain what stopped it and leave the work recoverable.

Check that the final brief, published phase tip and cloud starting commit agree before sending. Exercise fresh, reused and recreated checkouts. A confirmed withdrawal may retry normally. Reconcile an uncertain send before retrying. Cover named and automatic starts and leave local worker behavior intact.

Use an isolated origin and injected providers for `bun test ./skills/spec/tools/tests/cloud-launch.git.test.ts`. Check the resulting commits, claim, worker count and eventual return of work. No live customer branch or provider launch is required.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
