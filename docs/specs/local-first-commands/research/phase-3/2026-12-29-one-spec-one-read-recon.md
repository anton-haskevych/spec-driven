# Phase 3 recon: one spec loads one spec (2026-12-29)

Paths are relative to `skills/spec/tools/`, checked at `f024958f9`. Two explorers read the code, the parent measured on CRM's
real hub (read-only) at load 40 to 55.

## The seam

`context` (`commands/context.ts:150`), `graph` (`commands/graph.ts:16`), a named `doctor` (`doctor/run.ts:41`), the edit hook
(`doctor/file-check.ts:51,52`), `plan revise` (`plan/revision/preview.ts:81`), readiness (`commands/crew/proposed-readiness.ts:52`),
`plan apply` (`commands/plan.ts:92`), phase edits of plans in files (`plan/file-writer.ts:75-102`), card covers
(`commands/card/add.ts:63`, `edit.ts:89`) and `lessons` (`commands/lessons.ts:98`) call `loadNodes`, which parses every spec on
disk. `plan show` has `nodesAround` (`plan/revision/view.ts:60`), which still opens every guide and lists every folder.

**What an answer about X reads from other specs:**

| Fact | Reach |
|---|---|
| Waits, "blocked by" | What X points at, one hop |
| Release order (`ready/release-graph.ts:43`), relation cycle (`graph/checks.ts:36`) | What X points at, without end |
| "Needed by", superseded by, incoming waits, `changedWaits` | Who points at X, one hop |
| Required checks (`core/spec-completion.ts:27`) | For each spec above with a `check` phase: who waits on it, third specs too |
| Shared files (`graph/overlap.ts`) | Every open spec whose code map lists one of X's paths |
| A draft (`plan revise`, `phase add`, `--cover`) | Specs it names that X isn't linked to yet |

A map with more specs than needed gives the same answer. One with fewer doesn't.

**Ways to point at a spec:** relations in `CLAUDE.md` frontmatter, also of joined specs. Edges in phase frontmatter for plans in
files. `needs`, `needsMerged`, `needsDeployed`, `sameFilesAs` in phase documents on the board. Nothing in `progress.md`.

**Main in the hub:** `main_documents` holds the guides, plans and in-flight notes of the commit `synced.docs_tip`. Only
`documentsAt` without a scope fills it (`mainline/main-documents.ts:74`). A scoped read of an outdated hub goes to Git each time
and saves nothing.

## What it costs (CRM: 560 specs, 9,885 documents, 44 MB)

| Step | Time |
|---|---|
| `loadNodes` from disk | 250 ms warm, 1,100 ms cold |
| All bodies from the hub, then every node | 50 + 160 ms |
| All paths from the hub | 2 ms |
| Search all frontmatter in SQL for one name | 28 ms |
| Search the board's texts for one name | 1 ms |
| `git diff --name-only --merge-base origin/main -- <spec roots>` | 64 ms |
| `git status` or `ls-files --others` on the spec roots | 230 to 900 ms, it walks 31,844 files |
| `git remote get-url origin` | 7 ms each, 17 in one `status`, 9 in one `list table` |

So a new table for "who links to me" isn't needed. `git status` would eat what the narrow read saves.

## Reuse

- `docsOf`, `committedDocs`, `nodesFromSpecs`, `markRequiredChecks`, `specRoots`, `findable`, `changesBetween`, `documentsAt`.
- `askOriginOnce`. All 17 calls go through the default `systemRunner`, so the runner has to be handed down from `dispatch.ts`.
- `neighborhoodReport` and `projectWaits` take only specs with a folder. Both need `AnySpec`.

## Testing estimate

- First test, `tests/one-spec-read.test.ts`: a fixture with links in both directions, a third spec's wait on a check and a shared
  file. `context`-shaped answers (`neighborhoodReport`, `readySet`, doctor) from the narrow and the full load are equal.
  Fails today because there is no narrow load. `bun test ./skills/spec/tools/tests/one-spec-read.test.ts`.
- `tests/simulator/one-spec-read.test.ts`: opens as many specs among 1,000 as among 10. Phase 1's crew test is in another
  worktree, so only its folder is shared, not a helper.
- Task 3.5 needs real Git: one `*.git.test.ts` with a file as origin, listed in the allowlist.
- `commands/context.ts` (260 lines) and `graph/nodes.ts` (129) are fine if nothing is added to the first.
