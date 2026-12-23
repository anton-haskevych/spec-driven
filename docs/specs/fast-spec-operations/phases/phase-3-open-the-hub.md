# Phase 3 — The hub opens

**Goal:** One module opens a safe SQLite file per machine, with projects, events and automatic rebuild. Nothing uses it for decisions yet.

**Outcome:** nothing changes for you yet. Low risk: no command depends on it.

**Files to touch** (under `skills/spec/tools/` unless noted):
- `hub/open.ts`, `hub/schema.ts`, `hub/change.ts`, `hub/events.ts`, `hub/wait.ts`, `hub/project-id.ts`, `hub/event-kinds.ts`, `hub/replace.ts` (new)
- `tests/runtime-boundaries.test.ts`

## Implementation guidance

Follow `technical.md` §1. Start with `open.ts` and a test that runs several real processes against one file, because that is the property everything rests on. The probe scripts from the research are in the main checkout under `.git/evidence/fast-spec-operations/hubprobe`.

`change.ts` takes a function that edits state and returns the events and unsent rows, and refuses to commit without an event. `bookkeeping` beside it is a typed list of named operations. Nothing else is exported for writing. Both check `min_writer` inside the transaction. Test that with a wait that runs while it rises.

Replacing a damaged file stays small: detect it, open a new numbered file, tell whoever has the old one open. `schema.ts` marks the tables whose rows are copied from it, and each later phase marks its own. Test that a full disk or a refused permission does not start it.

Only the tables this phase uses exist: `meta`, `projects`, `clones`, `events`, `unsent`. Later phases add theirs and raise `SCHEMA`.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

- Nothing uses the hub yet, so phase 1's check for unused files would fail. Name `hub/` in `knip.jsonc` with that reason. Phase 5 removes the exception.
- `AGENTS.md` says "Git is the database" and lists where state lives. Add the hub and the import table there.
- `data_version` only compares within one open connection. Use the event number between processes.
- Linux removes the `-wal` and `-shm` files when the last connection closes, so a read-only sandbox can't open the hub then.
