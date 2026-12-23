---
---

# Phase 2 · Prove which completed phases are on the branch

**Goal:** Show whether the integration branch contains exactly the finished work that can ship now.

**Outcome:** The overseer can explain exactly what would ship and which unfinished work blocks it. Moderate effort. An unnoticed change could enter the release.

**Start with the [unticked handoff](../research/2026-12-20-wave-2-phase-evidence.md).** A clean checkout and zero claims can coexist with unfinished code on integration. Prove the candidate before describing what ships. Follow [contract 2](../technical.md).

**Files to touch** (relative to `skills/spec/tools/` unless otherwise specified)

- `crew/{settle-launch,read-landed-work,landed-work,closed-work,worker-progress}.ts`, `commands/crew/tick-settle.ts` and `crew/rules/release-contents.ts` (new)
- `plan/{state-source,phase-stage}.ts`, `plan/docs/{phase-doc,task-evidence}.ts` and relevant record readers
- `commands/crew/delivery.ts`, `pr/groups.ts`, `pr/actions/open.ts` and `context/babysit-pack.ts`
- `core/merge-tree.ts` for raw object, mode and merge comparisons

## Implementation guidance

Follow [the hub decision](../ledger/decision-fit-the-hub.md). Release 2.97.30 replaced the old close-out: an ended worker closes at once, whatever paperwork is missing. Keep that. Start from `phaseLanded` and `deliveryOf`, which already answer part of the question.

Begin with the [A to B handoff](../pr-opening.md). Verify the actual merge on main and its changes in this checkout before editing. If placement raced that handoff, preserve the tree and return the specific wait to the overseer. Preserve ordinary partial handoff and the ability to resume it. Keep the evidence needed to explain the final integration tip after the worker retires, including contributions before the first checkmark. A worker whose evidence could not be saved still closes. The release then waits for it.

Read the whole published plan, then inspect ownership, pending changes and the real difference between the proposed branch and main. Handle a merge-only resolution and changes already on main. Fail with an actionable reason when a path or task is unaccounted for. A selected set narrows the release description only after the branch is proven clean.

Reuse the raw diff and merge replay in the Git adapter. The documentation filter skips code and the startup conflict check permits edits inside conflict paths. Neither establishes release contents. Test an unrelated edit in the same conflict file as a valid resolution. Interrupt before and after the evidence write. Verify that the slot is free either way, one contribution survives the retry, and a competing question still blocks the release.

Expose an internal read-only result to the overseer and opener. Keep normal final and independent groups unchanged. The new decision must not yet cause PR creation. Report exactly which phases and commits would ship, what would wait and what blocks opening.

## Deliverables

The tasks are on the board: `phase tick ship-completed-phases 2 <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Proof and handoff

Extend `tests/crew-close-out-run.test.ts`, `crew-ordinary-holds.test.ts` and the [isolated Git fixture](../research/2026-12-20-craft-delivery.md). Exercise completed 1–2 with untouched 3–5, a checked partial 3, no ticks but code on integration, unpushed local work, incomplete board, and no new deliverable. Compare the candidate tree to independent expected contents. On refusal assert no push, PR, reservation leak or plan mutation.

Replay the anonymized existing plan from wave 4. Preserve unrelated approvals and all future deliverables. Explicitly account for earlier PRs and documentation already on main. Hand B's next worker the typed result and the exact fixture.
