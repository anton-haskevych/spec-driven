# Phase 3: persona council on the plan (2026-12-29)

Scope: which specs an answer needs, and merging main's documents in the hub with this checkout's own edits. Council: Robert C. Martin (coherence across the use case, layers, clean architecture, maintainability), Martin Kleppmann (staleness, Git states, smells), Kent Beck (tests that catch it, clean code), Linus Torvalds (cost, needless parts).
Inputs: the recon and preflight notes beside this file. Opinions from reading. Torvalds also timed read-only commands.

## Verdicts

| Question | Martin | Kleppmann | Beck | Torvalds |
|---|---|---|---|---|
| Narrow load with its own rule | keep | keep | only if measured to be needed | no, one full load |
| New table | no | no | yes, parsed facts | no |
| Edits here | merge before searching | merge each file before searching | as planned, two holes | as planned, three holes |
| First test | misses untracked files, checks of file sharers | misses every divergence from main | misses whose copy was read | same |

## Adopted

| What changes in the plan and where | Why |
|---|---|
| **B, C: one merged set of documents.** Main's files, with the files changed here laid over them by path. Search, narrow and full load all read that set. X itself still comes whole from disk | Martin, Kleppmann. Else a new link here is missed. A whole spec from here would hide main's newer guide behind one ticked box |
| **C: `--no-renames -z`,** against the commit whose documents are used, never `origin/main` by name | All but Martin named the first. Checked: Git's default prints only the new path, so the old spec would come back from main |
| **C: files on disk that main lacks** are looked up by name: a new spec folder, and `progress.md`, `code-map.md` or `revision.json` of a spec main has. A phase file that `progress.md` names is looked up when it is read | All four. Preflight finding 5 was wrong: a plan started in an existing prep spec is an untracked `progress.md` |
| **C: such a file counts only when Git doesn't track it.** A tracked, unedited one was removed on main while this checkout is behind | Kleppmann, Torvalds. `view.ts:65` has that fault today |
| **D: any failure means the full load from disk,** never "no edits". So does a spec root that main's set can't hold: deeper than one folder below the repository root | Kleppmann |
| **D: names twice:** the top root wins, as on disk | Kleppmann. Checked in `spec-folders.ts:42` and `spec-docs.ts:63` |
| **B: one index over three small questions** (paths, texts, search). SQL and memory differ only there | Martin wanted one implementation. This keeps the logic single without loading 44 MB for one spec |
| **A: check waiters are added last,** after the specs that share files | Martin |
| **E: `projectWaits`, `specRow` and `neighborhoodReport` take specs without a folder.** `graph suggest` gets every name | Kleppmann, Martin, Torvalds |
| **E: `doctor` without a name and `card check` use the full merged set** | Martin. Else `card add --cover` accepts a spec that `card check` then can't find |
| **G: `list` hands the same specs to `planProblem`** (`commands/list.ts:62`). Phases of finished specs that aren't shown stay closed | Martin, Kleppmann, Torvalds |
| **Tests:** random small graphs, narrow equals full, in the simulator folder with the reads for 10 and 1,000. One real Git test with a table of divergences and literal names and statuses, for a current, outdated and empty hub | Beck, Kleppmann. Random graphs answer the fear that the rule and its readers drift apart |
| **Names:** `specsAround` (rule), `SpecIndex` (port), `loadSpecsAround`, `loadEverySpec`. `nodesAround` in `view.ts` goes | All |

## Not adopted, and why

- **One full load for everybody instead of the narrow one** (Torvalds, Beck). Task 3.1 asks for the same number of reads with more specs, and both put 3,000 to 5,000 specs at over a second. Their concern is met by the random comparison.
- **A table of parsed facts** (Beck). A second copy with a parser version, kept by several plugin versions at once. The search takes 28 ms.
- **`loadFolderSpecs` for `loadNodes`** (Martin). Twenty tests and callers for a name. The new entries say where they read.
- **Bare `list` and the board** (Beck). They read main from the hub already. Their time goes to worktrees, which is phase 1.

No forks.
