---
work: code
code: true
---

# Phase 5 — Branch saves keep no notes

**Goal:** A save from a branch is worked out from HEAD and origin and leaves in one push.

**Outcome:** A save that was cut short is finished by the next one, whatever the agent did in between, and agents wait less for each save. High care: this is how every document reaches main.

**Files to touch** (under `skills/spec/tools/` unless the path says otherwise):
- `publish/{save,snapshot,render,push}.ts`, `publish/commit-onto.ts`, `publish/save-rules.ts` with `tests/save-rules.test.ts` (new)
- `commands/{publish-docs,push}.ts`
- `publish/{publish,resolve-docs,resolve-docs-tree}.ts`: only the leftovers
- `close/{gather,points}.ts`
- `commands/finish.ts`, which runs the same save
- `skills/spec/references/send.md`, `skills/spec/references/tools/publication.md`, `skills/spec/SKILL.md`
- `tests/{publish.git,publish-commands.git,snapshot.git,push.git}.test.ts`, `tests/save-recovery.ts`, `tests/close-verdict.test.ts`

## Implementation guidance

[Technical §2 and §3](../technical.md#2-a-branch-save-publishsavets-publishsnapshotts). `no-notes-hard-cases` is a working model of the whole save in about 40 lines. Read it before the old code. **It has two mistakes.** It gives the document commit all merge bases as parents: take one, the base whose files it has (`code-through-saves`). And it asks what changed since that base: ask what merging would change on main (`doc-put-back`).

Go in this order: the document commit from the merge base, then the record in the branch, then the one push, then who may leave. Lanes and conflict fixes still use the old functions after this phase, so leave those files standing and move only `authorSave`. One thing in them has to change now: they refuse over a note that an older version left, and `authorSave` no longer clears it. An agent with a conflict would be sent to `resolve-docs`, which refuses every time (technical §2, *Leftovers*).

The record comes before the push. The old lesson "never put a snapshot on the branch before it landed" was about the search for its subject. With the merge base as the start the reason is gone, and the new subject keeps older versions from being misled.

Once main no longer waits for the branch, a document with a key in it could reach main while the branch is held for that key. So a key holds both. Ask about the agent's own commits: a person clears a commit by its name, and the document commit is a new one.

Two things stay as they are and are easy to lose: a document conflict doesn't hold back the branch, and `push` on a branch sends no documents. The table in technical §2 says what each command sends, also with `docs: branch`, and who takes over each duty of `openSave`.

`retryRaces` waits between tries, so the save becomes async, and with it `prepareDocs`, `pushReport` and `finish`.

The paragraph "Interrupted author save" in `send.md` becomes one sentence: run the same command again, from any state. Step 4 there calls an unreachable origin `Blocked:` and forbids a retry. The new lines name a command, so they belong to step 3. `tests/skill-send-wiring.test.ts` pins parts of that file.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

- [Craft](../research/2026-12-30-craft-saves-without-notes.md) lists which tests protect behavior that must survive and which only pin the old way. `save-recovery.ts:186` expects the refusal.
- Mode files are close to their limit of 28,000 characters, and `send.md` counts in prep. The new text has to be shorter than the old.
- `trees/prune.ts` takes a reflog line `Merge made` for somebody's own work. Move the branch with `git update-ref`.
