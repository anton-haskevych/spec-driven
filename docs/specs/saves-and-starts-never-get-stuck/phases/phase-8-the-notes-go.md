---
work: code
code: true
---

# Phase 8 — The old notes go, and one place sends

**Goal:** Nothing in the code stores how far a save got, and every file that may push is named.

**Outcome:** The next command somebody writes gets the good behavior without knowing about it. Nothing you'd notice.

**Files to touch** (under `skills/spec/tools/` unless the path says otherwise):
- `publish/{save-attempt,save-send,save-scope,publications,snapshot-checkout,publish}.ts`: delete what is left
- `lint/one-way-out.ts`, `lint/exceptions.json` (repository root), `tests/one-way-out.test.ts`
- `skills/spec/{SKILL,capabilities}.md`, `skills/spec/references/**`
- `AGENTS.md`
- `docs/specs/_ledger/gotcha-snapshot-on-branch-not-on-main-becomes-the-base.md`
- `tests/{publications,save-send}.test.ts`, `tests/old-files/old-claims.test.ts`

## Implementation guidance

After phases 3, 5, 6 and 7 nobody calls `openSave`. Delete it with everything only it used, after `containsCommit` and `advertised` have a new home, and let `bun run unused` show what is left. The table `publications` stays in the schema, because older versions on the same Mac still write it.

Then close the door behind it. The lint rule skips `publish/` and `sync/` as a whole. It also can't tell a push from a fetch. Give pushes a way of their own that counts in these folders too, and name the files that push, each with its reason, so that a new one is flagged at the edit. `tests/one-way-out.test.ts` refuses exceptions there today.

Search the guides and printed lines for "original save", "Preserve", "not finished" and "Do not resend". [Craft](../research/2026-12-30-craft-saves-without-notes.md#text-for-agents-that-becomes-untrue) has the list. In `AGENTS.md` the row about how far publishing got goes, and one sentence says the rule: store what stays true, read the present again.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

- `capabilities.md` forbids getting around a refusal with another command. That stays. It only hurt because the named command could not work.
- The lesson about the snapshot subject is superseded, not deleted. Older versions still behave that way.
