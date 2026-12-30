# Phase 3 preflight: one spec loads one spec (2026-12-29)

## Findings that change the plan

1. **"A cheap answer to who links to me" needs no table.** A text search in SQL finds the candidates (28 ms), the parser decides
   (`graph/relations.ts:15`, `core/phase-edges.ts:15`). A table would be a second copy that older versions don't keep.
2. **Required checks reach third specs** (`core/spec-completion.ts:27-49`). Waiters have to be loaded for every linked spec that has
   a check, not only for X.
3. **Shared files are not a link** and still are in the answer of `status` and the doctor (`graph/overlap.ts:25`). The phase text
   names only relations and waits.
4. **`nodesAround` ignores edits here to other specs** (`plan/revision/view.ts:65` reads a folder only when main lacks the spec).
   "This checkout's own edits still count" isn't true today.
5. **`git status` is no way to find those edits.** It costs as much as the load it replaces. One `git diff --merge-base` answers for
   commits, staged and unstaged files. New folders come from one directory listing. An untracked file inside a spec that is
   otherwise unchanged can't change a link: a phase counts only when `progress.md` names it, and that is a tracked edit.
6. **An outdated hub is read through Git on every scoped read** (`mainline/main-documents.ts:56`). `documentsAt` without a scope
   takes only the difference and saves it. Use that as the way back.
7. **`git remote get-url origin` comes from the default `systemRunner`,** so wrapping `deps.runner` alone changes nothing
   (`dispatch.ts`, `systemContextDeps`, `systemBoardDeps`).
8. **`loadSettings` costs its Git call, not its file.** Publication reads the settings again on purpose
   (`commands/publish-docs.ts:32`), so keeping the parsed settings for a whole command would break that check.

## The design against the canon

Policy and detail: which specs belong to an answer is a pure rule, how they are read is a detail. So `graph/around.ts` decides with
a small port, and `mainline/` implements it on SQL and on a commit's documents. Dependencies point from `mainline` to `graph`, as
`mainline/load.ts` already does. Callers ask one function and don't know where a spec came from.

## Amended plan

- **A. The rule.** `graph/around.ts`: `nodesAround(names, shelf, joined)` returns the map. `Shelf` is
  `{ has(name), open(names), naming(names), sharing(paths) }`. It follows waits, `needs` and `part-of` to the end, takes other
  relations one hop, adds who points at X, who waits on a check of any of them, and who shares X's files. Finished specs that only
  share files are left out. `RecordView` gets `naming(text)` for the board's side.
- **B. Main's specs.** `mainline/spec-shelf.ts`: the shelf on the hub, inside one read transaction, and the same on `CommittedDocs`.
- **C. Edits here.** `workspaces/edited-here.ts`: specs that this checkout changed, deleted or added. They come from disk, others
  from main. X itself always comes from disk.
- **D. The entry.** `mainline/load-nodes.ts`: `loadNodesAround(projectDir, names, deps)` and `loadEverySpec(projectDir, deps)`.
  Order: hub at main's commit, else `documentsAt`, else (no main) everything from disk as today.
- **E. Callers** as in the recon. `doctor` without a name and `card check` ask about all specs and keep `loadNodes`.
  `graph` gets the board's marks. `workspaces/views.ts:34` loads only the specs its worktree changed.
- **F. Origin once.** `runForSession` wraps the runner and the commands above take it from there.
- **G. `list table`** uses `loadEverySpec`.
- **Tests:** equal answers, equal reads among 10 and 1,000, and one real Git test for 3.5.

First test: `neighborhoodReport`, `readySet` and `runDoctor` for one spec are equal from the narrow map and from `loadNodes`, on a
fixture where dropping any one row of the reach table changes the answer.

## Defaults applied

- Main wins over an unedited, older copy here. An edited spec comes from here, also when main moved on.
- Without any main the old full load stays.
- Settings are parsed again. Their Git call isn't repeated.

## Forks for you

None.
