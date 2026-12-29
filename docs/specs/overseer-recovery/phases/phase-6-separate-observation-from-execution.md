---
needs: [5]
same-files-as: [3, 4]
pr: E
why: {"5":"The module checks protect the observation boundary as callers migrate."}
work: code
code: true
---

# Phase 6 · Separate observation from execution

**Goal:** Let an agent inspect a plan or crew without constructing the operations that start workers or publish changes.

**Outcome:** Showing a plan or previewing the next worker cannot launch a worker, drain saves or create a checkout.

**Files to touch:**

Start under `skills/spec/tools/` unless the path names a repository file. commands/crew/{crew-workers,preview-crew,proposed-readiness,cloud-ports,tick-ports,tick-crew,open-crews}.ts, crew/worker-ports.ts, core/git-seams.ts, plan/read-plans.ts, mainline/main-documents.ts, dispatch.ts and the existing entry and preview tests.

## Implementation guidance

Start at seenNow and folderFinder. Pass a read-only worker observer or a folder lookup where that is the complete need. Remove launch construction and throwing placeholder callbacks from observation paths. Keep provider lookup, live identity checks and old-installation handling where required. Decouple the board observer from a full scheduling pass.

Separate reads, writes and sender creation at composition. The reader should not import a concrete sender to supply a plan. Reuse the same observed inputs across a preview and its explanation. Keep named requests narrow while retaining all references capable of changing the answer. Preserve project-wide views and explicit local reads. A preview must not migrate data, start a worker, drain saves or write to origin.

Keep review status and open questions when projecting a proposed revision in `proposed-readiness.ts`. For an unstarted, unreviewed spec, compare plan show and preview before and after the review lands. Projected changes alone cannot clear the review requirement.

Compare actual imports and calls along the selected path. If help or a local read initializes unused adapters, resolve the requested handler and its dependencies in the existing registry. Preserve help text, bootstrap, startup protections and both host entries. Do not claim a startup win from fewer reachable modules alone. Protect read capabilities here with focused caller checks. Phase 5 owns general import checks. Phase 3 owns revision preview and apply, including their enrollment rules.

## Deliverables

The tasks are on the board: `phase tick overseer-recovery 6 <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

Apply the [shared architecture and enforcement rules](../architecture.md) to this change. Preserve the [original recovery contract](../technical.md). Record the removed path, the surviving owner and the failure the caller test catches.
