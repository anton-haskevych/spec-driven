---
gate: design
---

# Phase 4 · Parallel worker startup

**Goal:** Start independent workers together without leaving an assignment stranded before work begins.

**Outcome:** Starting one worker no longer strands another before it can claim its work. The calendar inventory can proceed once without disturbing other assignments.

## What happened

On December 17, 2026, the CRM overseer running spec-driven 2.93.6 assigned the ballroom inventory (1a) and hosting preparation (8b) in `competition-directory-enrichment`. The first worker received its assignment at 16:01:01 Pacific. While the second checkout was being prepared, the first worker stopped with this error:

> native entry: writer protection: workspace lease held; check the pending operation

The lock cleared. The hosting worker took its claim and continued. The inventory worker had already ended its turn without taking a claim, changing files or completing a task. The overseer still held its reservation and expected a handoff. Sending another message would create a second turn that the installed workflow does not accept for that assignment.

## What must be true

- A successful launch means the worker can take its claim and begin the requested work. An entry in the run history alone is insufficient.
- Starting hosting alongside inventory must not strand either worker. The original calendar task must be able to proceed exactly once.
- Existing workers, their changes and their ownership stay intact. No manual deletion of reservations or worktrees is required.

Anton will discuss the approach in a fresh session. The design is open.

## Deliverables

The tasks are on the board: `phase tick overseer-delivery 4 <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
