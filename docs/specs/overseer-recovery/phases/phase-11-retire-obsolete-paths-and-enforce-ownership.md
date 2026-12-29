---
needs: [7, 8, 10]
same-files-as: [1, 2]
pr: J
why: {"7":"Protect the final dependency and authorization decisions.","8":"Protect partial-scan and pre-send recovery.","10":"Check all consequential outcomes and their recovered paths."}
work: code
code: true
---

# Phase 11 · Retire obsolete paths and enforce ownership

**Goal:** Remove the remaining ways to bypass the migrated decisions and leave a small, navigable implementation.

**Outcome:** The normal Bun gate prevents future code from bypassing the shared decisions and the simulator reproduces the original failures.

**Files to touch:**

Start under `skills/spec/tools/` unless the path names a repository file. dispatch.ts, core/git-seams.ts, plan/read-plans.ts, commands/crew/, runtime/, scripts/phase-tests.ts, bunfig.toml, tests/{runtime-boundaries,host-decisions}.test.ts, tests/simulator/ and the affected host guides.

## Implementation guidance

Use [the ownership map](../architecture.md#ownership) to find the remaining duplicate implementations. Delete obsolete reader wrappers, duplicated branch probes, ad hoc retry policies, English parsing and stale test-only helpers after migrating callers. Tighten the relevant import zones and remove their legacy exceptions. Keep compatibility readers still required by deployed versions. Update the code map to point to a single decision owner for each business question.

Prove the normal PR gate catches an indirect forbidden dependency and a semantic failure even with hooks disabled. Ensure both installed entries still dispatch the same operation, including aliases, and never load development lint plugins in a customer project. Keep selective verification fast and preserve the existing unused-code check.

Close with the normal caller fixtures for the independent review, the delayed handoff and the five-worker sequence. Show what work was removed, which conflicting action stayed blocked and which unrelated action continued. Attach observations to the delivering changes. No separate verification release, telemetry service or hosted pilot is required.

## Deliverables

The tasks are on the board: `phase tick overseer-recovery 11 <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

Apply the [shared architecture and enforcement rules](../architecture.md) to this change. Preserve the [original recovery contract](../technical.md). Record the removed path, the surviving owner and the failure the caller test catches.
