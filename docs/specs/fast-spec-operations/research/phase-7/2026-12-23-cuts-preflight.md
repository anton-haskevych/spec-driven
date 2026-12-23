# Phase 7, tasks 7.4 and 7.6: preflight of the speed cuts (2026-12-23)

Input: `2026-12-23-cuts-recon.md`. Paths start at `skills/spec/tools/`.

## Findings that change the plan

1. **`readAssignments` doesn't only show, it also refuses** (`plan/revision/preview.ts:142-144`, "Cannot change assigned work"), and `plan/revision/save.ts:80-95` runs the same code while it applies. Claims from the hub there would let a revision change a phase somebody took ten seconds ago. So the caller says where from: `plan show` and a preview from the hub, `--apply` from origin. The rows look the same either way, because the hub keeps the listing as origin gave it (`claims/claim-store.ts:36`), so `verify` between preview and apply keeps working and a newer claim makes it refuse.
2. **The folder a command runs in has to be read every time** (`board/folder-look.ts:53`, `own`). A spec whose plan is in files is ticked in that folder without a commit, and `list` right after it has to show the tick. The recon's rule ("older than a minute") would hide it. One status stays.
3. **The limit per look can't hold for folders nobody read at their commit** (`workspaces/scan.ts:62`, `files` is absent when `head` moved). Without them the specs they change are missing from what is ready, and nobody would see that. They are read whatever the number.
4. **The project from the hub's `clones` table isn't worth it.** `sync`, `push`, `publish-docs` and `session` don't bring the hub up to date first (`dispatch.ts`, no `board`), so after `git remote set-url` they would write to the old project. It saves 25 to 40 ms once Git starts directly. Dropped.
5. **`paths()` has to stay a list nobody changes.** 20 callers, all filter or map, but the type allows sorting in place. It becomes `readonly string[]`.

## Canon and house rules against the change

- **One owner per decision.** Which folders are read is decided in `foldersToCheck` (pure, `workspaces/folder-rules.ts`) and nowhere else. `lookAtFolders` only says what was seen there: sessions and documents both become `Activity`. That removes the second meaning of `always` ("list it even when main has its commits" and "read it now"). Two names for two things: `own` is read every time, `listed` is kept although main has everything.
- **Idiom.** `ReadFrom` (`record/read.ts:27`) already names where a read comes from: `hub`, `origin`, `clone`. `readAssignments` takes the same word.
- **Dependency rule.** `plan/revision/` may import `sync/shared.ts`? It is a rules-and-reads folder, not `commands/`, and `board/` does the same. The boundary test decides.
- **Placement** (`trees/place-system.ts:86`) keeps its live checks of the one folder: `occupants()`, `hasUncommittedChanges`, `fetchPublished`. The board gives it only which phase is at work where. One new refusal: a claim on origin that can't be read stops it. `claim take` refuses then too.
- **Guard blindness.** Nothing fails when a command asks the remote behind the hub's back. `plan show` did for the whole phase. The test for finding 1 counts network calls, for this one command.

## Amendments

1. `Activity` from sessions and session documents. Rule: due is unread, or older than a minute, or the clock went back. Unread ones are all read. Of the others at most three: first those where somebody was at work since the last read, the one that waited longest always among them.
2. `own` always, as today.
3. `readAssignments(git, from)`. `prepareRevision` passes it on, `save.ts` says `origin`.
4. `existingSpecBranches` stays live and asks for this spec's branches only.
5. Item 7 of the recon is dropped.
6. No test for speed. `folder-rules` and `board-folder-look` change with the rule, one test for `plan show`.

## Defaults applied

- Three folders per look besides the own one.
- `git worktree add` (16 s in CRM), `ps` and Markdown stay as they are.

## Forks for you

None.
