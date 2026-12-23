# Phase 11 — Closing does the work

**Goal:** One command does and checks everything closing needs, and its sentence says only what was checked.

**Outcome:** you stop asking about handoff, status, documents and cleanup: it is done, and you get one sentence. Low risk.

**Files to touch** (under `skills/spec/tools/` unless noted):
- `commands/finish.ts`, `close/*`, `close/step-rules.ts` (new)
- `trees/prune.ts`, `trees/prune-background.ts`, `publish/snapshot.ts`, `doctor/*`
- `skills/spec/handoff.md`, `update.md`, `babysit.md`, `SKILL.md`

## Implementation guidance

Follow `technical.md` §6. `closeVerdict` is a plain function already. Extend its facts and let it return every open point instead of the first.

Use one answer for each question wave 2 found answered several times: uncommitted work, commits on the remote, phase finished, PR state. Delete the others.

`close-check` stays and only reads. Prep, create, review, idea and `update.md` call it while the session goes on. `finish` in those places would release the claim in the middle of the work.

Then cut `handoff.md`. Steps the command does leave the prose. What stays is what only the agent can do: write the note, the lessons and the documents.

Journals name their specs in `specs:`. The check covers those files being committed and published. It can't judge whether their text is right, so the sentence must not claim that.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

- A commit that waits for a release is saved on its own ref (`technical.md` §3). `finish` names it and still says the session can close.
- An unreadable fact always blocks. Keep that.
- Anton wants one plain sentence, never a checklist.
- Never remove a folder another crew might still use: a live worker, claim or place on it blocks.
