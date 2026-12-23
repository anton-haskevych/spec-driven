# Phase 7 recon — the board reads from the hub

Paths start at `skills/spec/tools/`. Two Sonnet explorers, own reading and own measurements, code at `6756dcc2`.

## Where the time goes (CRM, 21 folders, 524 specs, 4,327 board documents, warm caches)

One `list`, 9.1 s. A `crew tick` loads the same thing one to three times (`commands/crew/tick-ports.ts:24`, `tick-crew.ts:39` before each start), so it wasn't run for real: a tick closes and starts workers.

| Part | Time | Calls |
|---|---|---|
| Remote, one after the other | 4.2 s | main `ls-remote` 0.75 and `fetch` 0.33, record `fetch` 0.77 and `ls-remote` 0.61, claims `ls-remote` 0.62 and `fetch` 0.13 |
| `for-each-ref` ahead/behind over 230 branches | 0.4 s | one |
| `status` and `diff` of the spec documents in each folder | 2.4 s | 34, eight at a time |
| `status` again for folders with session documents | 1.4 s | 3, one at a time (`board/local-work.ts`) |
| Reading main's documents and working out states | 1.2 s | 8,700 files from `spec-board/base` |
| Reading the record from Git | 0.7 s | `ls-tree`, `cat-file --batch` |

- The record from the hub: 4 ms, and 6 ms to parse all of it.
- A round of phase 6 with nothing new: 1.3 s. `ls-remote` is 0.7 of that, the rest is one `git log` per branch, one at a time (`sync/fetch.ts`, `newest`).
- GitHub, one query for open PRs with CI and 100 ended ones: 1.4 to 2.0 s. Today's two `gh pr list` calls: 1.1 and 0.8 s.

## The seam

- `board/load.ts` is the one loader behind `list`, `board`, the page, `crew tick`, `crew launch`, `plan show` and `ready --order`. Its parts: `loadMainline`, `readPlans`, `fetchPrLists`, `remoteHeldClaims` or `readRemoteClaimDocuments`, `scanListedWorkspaces`, `withLocalWork`.
- `readPlansAt` (`plan/read-plans.ts:141`) is the plan read of about 18 commands. It is synchronous and often lazy (`phaseContext`, `plansOnDemandAt`), so it can't run a round itself.
- `syncPrDocs` writes changed PR documents and merge proofs from inside a board read, then loads the board a second time.
- `baseProject` hands out a folder with main's documents to eight callers: the board, `claims/world.ts`, `core/land-on-main.ts`, `plan/board-base.ts`, `plan/upgrade-send.ts`, `commands/join-tidy.ts`, `commands/managed-status.ts`, `runtime/codex/ordinary-context.ts`. An earlier spec chose a folder because a made-up `spec.dir` silently read the current directory (`docs/specs/spec-board/ledger/decision-base-from-git-archive-cache.md`). The compiler can rule that out if a spec from a commit has no `dir`.
- Nobody reads the files in `spec-board/record`. Only the age and tip of the newest copy are used (`commands/record.ts`, `runtime/codex/record-status.ts`).
- Decisions that must stay live already are: `hasUncommittedChanges` and `pinBranch` when placing, `sharedLaneProblem`, `completionProblem`, the claim push, releases (`crew/read-release-contents.ts`), every record write (plans again at the tip).

## Reuse

`confirmedRecord`, `confirmedClaims`, `seenPulls`, `current()`, `tellHub`, `originClaimListing`'s decoder (feed it rows from the hub), `toPrRows` and `rollupToChecks` (feed them one GraphQL answer), `parseWorktreeList` for heads, `extractDocs`' reader without its writing half.

## Testing-issue estimate

First test: `tests/board-from-hub.test.ts` on a temporary hub. A stored round (record, claims, main, PRs) and a runner whose network calls throw. Load the board twice: the same rows, no `ls-remote`, `fetch` or `gh`, and the age of the remote part in the header. Command: `bun test ./skills/spec/tools/tests/board-from-hub.test.ts`. Fails today because the load fetches.

Obstacles:
- 22 test files swap the record through `core/git-seams.ts`. The hub read has to go through the same seam.
- `record-readers.git`, `mainline-record.git`, `board-inputs.git`, `plan-changed-writes.git` and `close-plan` count fetches or expect another clone's push at once. They need a round first, or a later time.
- `mainline-base-cache.git` and `record-mirror.git` test what goes away. What a path or a blob may look like (`exact-docs.ts`) has to stay covered.
- `board/load.ts` is at 236 lines and has to get smaller.
- `hub/schema.ts` creates tables but never adds a column to one that exists. Tables of phases 5 and 6 are on this machine already from trial runs.
