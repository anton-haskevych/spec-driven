# Phase 10 — One person stops, another continues

**Goal:** Everything a person did is on the remote as they do it, and picking it up starts from exactly there.

**Outcome:** when Taras goes to sleep you continue where he stopped, unsaved edits included, without asking for a briefing. Low to medium risk.

**Files to touch** (under `skills/spec/tools/` unless noted):
- `sync/branches.ts`, `sync/saved-edits.ts`, `sessions/saved-edits-rules.ts` (new)
- `hooks/hooks.json`, `codex-hooks/hooks.json`, `context/packs.ts`, `skills/spec/resume.md`, `execute.md`
- `commands/context.ts`, `sessions/*`

## Implementation guidance

Follow `technical.md` §5. Every machine writes only its own saved copy. With one shared place, the first turn of the person who continues would overwrite the edits of the one who stopped.

Build saved edits with a private index, copied from the folder's real one, so the person's folder, index and branch stay untouched. Prove that with a real Git test, including an untracked file, a deleted file, an ignored one, a secret and one over 20 MB.

Phase 2a already brings the folder up to date and shows who stopped. This phase adds what needs the sync.

A closed lid sends nothing and ends nothing. So edits are saved at the end of each turn, and taking over another machine's claim is always a person's word, never a guess that their session ended.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

- Automatic pushes to an integration branch ask `mayPush` first (`technical.md` §3). Waiting for the end of a chunk is not enough.
- Example to replay: December 16, `tags` from Taras to Anton.
