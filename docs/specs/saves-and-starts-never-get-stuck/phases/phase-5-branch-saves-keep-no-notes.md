---
work: code
code: true
---

# Phase 5 — Branch saves keep no notes

**Goal:** A save from a branch is worked out from HEAD and origin and leaves in one push.

**Outcome:** A save that was cut short is finished by the next one, whatever the agent did in between, and agents wait less for each save. High care: this is how every document reaches main.

**Files to touch** (under `skills/spec/tools/` unless the path says otherwise):
- `publish/{save,snapshot,render,push}.ts`, `publish/save-rules.ts` (new)
- `commands/{publish-docs,push}.ts`
- `close/{gather,points}.ts`
- `skills/spec/references/send.md`, `skills/spec/SKILL.md`
- `tests/{publish.git,publish-commands.git,snapshot.git,push.git}.test.ts`, `tests/save-recovery.ts`, `tests/close-verdict.test.ts`

## Implementation guidance

[Technical §2 and §3](../technical.md#2-a-branch-save-publishsavets-publishsnapshotts). `no-notes-hard-cases` is a working model of the whole save in about 40 lines. Read it before the old code.

Go in this order: the document commit from the merge base, then the record in the branch, then the one push, then who may leave. Lanes and conflict fixes still use the old functions after this phase, so leave those files standing and move only `authorSave`.

The record comes before the push. The old lesson "never put a snapshot on the branch before it landed" was about the search for its subject. With the merge base as the start the reason is gone, and the new subject keeps older versions from being misled.

Once main no longer waits for the branch, a document with a key in it could reach main while the branch is held for that key. So the gate is asked for main's commit too.

The paragraph "Interrupted author save" in `send.md` becomes one sentence: run the same command again, from any state. `tests/skill-send-wiring.test.ts` pins parts of that file.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

- [Craft](../research/2026-12-30-craft-saves-without-notes.md) lists which tests protect behavior that must survive and which only pin the old way. `save-recovery.ts:186` expects the refusal.
- Mode files are close to their limit of 28,000 characters, and `send.md` counts in prep. The new text has to be shorter than the old.
- `trees/prune.ts` takes a reflog line `Merge made` for somebody's own work. Move the branch with `git update-ref`.
