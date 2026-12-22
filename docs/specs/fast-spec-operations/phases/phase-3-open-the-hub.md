# Phase 3 — The hub opens

**Goal:** One module opens a safe SQLite file per machine, with projects, events and automatic rebuild. Nothing uses it for decisions yet.

**Outcome:** nothing changes for you yet. Low risk: no command depends on it.

**Files to touch** (under `skills/spec/tools/` unless noted):
- `hub/open.ts`, `hub/schema.ts`, `hub/change.ts`, `hub/events.ts`, `hub/wait.ts`, `hub/project-id.ts`, `hub/rebuild.ts` (new)
- `tests/runtime-boundaries.test.ts`

## Implementation guidance

Follow `technical.md` §1. Start with `open.ts` and a test that runs several real processes against one file, because that is the property everything rests on. The probe scripts from the research are in the main checkout under `.git/evidence/fast-spec-operations/hubprobe`.

`change.ts` takes a function that edits state and returns the events and unsent rows. It is the only exported way to write, so a change without its event can't be written.

Keep the tables to what phases 4 and 5 need. Later phases add theirs.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

- `data_version` only compares within one open connection. Use the event number between processes.
- Linux removes the `-wal` and `-shm` files when the last connection closes, so a read-only sandbox can't open the hub then.
