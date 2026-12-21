---
shape: guardrail-alone
---

# Phase 1 · Catch release loops before assigning work

**Goal:** Help the overseer find and repair circular waits without changing normal review or burdening a small plan.

**Outcome:** The overseer catches impossible waits early and fixes clear sequencing issues without interrupting unrelated work. Moderate effort. The main risk is moving a genuine prerequisite.

**Start with the [overseer replay](../research/2026-12-20-wave-4-overseer-startup.md).** One plan says “Verify on production after the PR merges” inside the implementation task. Another uses local Playwright and a remote sandbox available today. Only the first needs a separate follow-up. Preserve the acceptance criteria in both. See [design A](../design.md) and [contract 1](../technical.md).

**Files to touch** (relative to `skills/spec/tools/` unless otherwise specified)

- `skills/spec/{SKILL,create,update,review,execute,oversee-crew,native-entry}.md`, README and `doctor/task-phases.ts`
- `core/phase-edges.ts`, `plan/docs/{phase-doc,spec-plan}.ts`, `plan/state-source.ts`, `ready/{delivery,ready-set,refs}.ts` and plan input, export and graph consumers
- `commands/crew/{overseer,controller,proposed-readiness,tick-ports,targeted-launch}.ts`, `runtime/codex/ordinary-crew.ts` and `plan/revision/{scope,transfer,preview,save}.ts`
- `ready/build-order.ts`, `commands/crew/{readiness,tick-refill,wait}.ts`, `crew/{edit-scope,managed-tick-picks,wait-project,wait-board}.ts` and `runtime/codex/phase-structure-source.ts`
- `plan/{record-tick,intents,ops/tick,ops/task,docs/pr-doc,pr-sync,delivery-history}.ts`, `pr/actions/open.ts` and `plan/read-plans.ts`

## Implementation guidance

Change the blanket prohibition on verification phases in the authoring and correction prompts. Keep routine quality checks in place. Distinguish checking a published version from checking a branch. Limit standard review changes to preserving correctly separated follow-ups. Keep the five existing reviewers.

Use the same graph for the proposed layout and active run. Explain the wait as a path, including the PR that closes the loop. Run before first placement, after transfer or resume and again on relevant changes. The overseer owns the quick text check and may use a fresh agent for an ambiguous chain. Never force parallel work. Keep ordinary sequential plans fast.

Use protected preview and apply. Cover one owner with two distinct starting conditions, before initial layout selection and after a run exists. Keep the active controller in charge. A plain completion dependency can start verification early. Demonstrate merge-only and deployment waits separately. Preserve the release owner for non-code checks and the route for recording actual evidence. Leave the operation pending when its own authority is absent.

Exercise a pending decision on the only outward gate. The revised plan must retain that gate, its question, later work and all consumer waits. An answered approval, active assignment, uncertain publication or ambiguous scope must remain protected. Never move a live action just to obtain a green schedule.

## Deliverables

The tasks are on the board: `phase tick ship-completed-phases 1 <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Proof and handoff

Extend `tests/ready-build-order.test.ts`, `crew-readiness.test.ts`, `crew-targeted.test.ts` and `plan-revision.test.ts`. Prove the repair through the bound overseer in the ordinary crew fixture. A passing update command alone does not exercise that authority. Include a running crew that repairs an old plan without a restart. Confirm an independent worker remains eligible and the deployed check waits.

Compare both predictions and dispatch for combined and separate layouts. Change only task wording before refill. The affected pick waits for inspection. Exercise a cross-spec merge prerequisite with a concurrent edit, park or unpublished producer. Check automatic and targeted admission and an unaffected sibling. Verify an older clone cannot bypass the new wait.

Replay a queued code tick after moving its task to a post-release check. Preserve the queue and prove the check remains open. Include an unchanged retry. Then exercise a held green PR, an external squash merge and the authorized owner's evidence update on each host. Let the empty crew wake through ordinary wait and start the consumer once. A new task on the producer must invalidate old coverage. Keep the consumer waiting without proof.

Release A can stand alone. Hand the graph result, revision path and scenario to B. Do not use a future partial PR to prove this phase.
