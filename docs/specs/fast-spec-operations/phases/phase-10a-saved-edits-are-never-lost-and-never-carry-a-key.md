---
---

# Phase 10a — Saved edits are never lost and never carry a key

**Goal:** The copy of somebody's unsaved edits stays until its content is safe elsewhere, a restore tells the truth, and no key leaves with it.

**Outcome:** you can rely on the automatic copy: it is still there when your folder is gone, and passwords stay on your computer. Medium risk: it decides what is deleted and what is sent.

**Files to touch** (under `skills/spec/tools/`):
- `context/saved-edits.ts`, `sync/send-work.ts`, `sync/restore-edits.ts`
- `sync/saved-edits.ts`, `sync/added-lines.ts`, `sync/outgoing-commits.ts`, `workspaces/changes.ts`, `sessions/secret-rules.ts`, `sessions/set-passwords.ts`
- `plan/push-gate.ts`, `publish/push.ts`, `core/spec-folders.ts`, `close/` for journals and keys

## Implementation guidance

A rehearsal of the release found these faults on December 23. The report with causes and scripts is `.git/evidence/fast-spec-operations/move-rehearsal/release-5/FINDINGS.md` in the main checkout. The rehearsal goes on and may add to it. Reproduce each fault with its script in a sandbox of your own before you fix it.

A clean folder does not prove that the edits are safe. Somebody may have deleted the folder and made it again. Delete a copy only on a positive reason. A copy too many costs little, a lost one costs somebody's day.

When a file can't be checked for keys, leave it out and name it. Never send it unchecked.

Phases 11 and 11a on group F remove finished folders. Stay out of `trees/prune.ts`.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
