# Phase 7 recon: the rest behind the ports (2026-12-29)

Checked at `472c71df2`. One wave of two explorers, plus a type check that was reverted. Paths are relative to `skills/spec/tools/`.

## The seam

- **Everybody gets the whole Git.** `gitAt(cwd, runner)` (`core/git.ts:12`) answers with a `Git` whose `run` takes any words. 136 files call it, about 390 lines run something. `localGitAt` (`core/local-git.ts:16`) has one user, `commands/resolve-docs.ts`.
- **Most code never goes out.** Of 934 functions that take a `Git` or a `Runner`, 534 reach nothing remote. 282 reach remote Git, most of them through a few helpers: `pinDefault`, `leasePush`, `fetchTip`, `bringCommit`.
- **What stops a way out today** is the lint rule (words in an array, plus some names) and `tests/one-way-out.test.ts` (imports of commands). A list of words in a variable passes both, and so does a `Git` handed to a helper outside `commands/`.
- **Type check, tried and reverted:** `Git.run` that takes only the local verbs and Git's own options gives 59 errors in 36 files. About 40 of them are the lines that go out. The other call sites compile as they are.

## Exceptions that end with this phase

| File | Asks origin for | Kind |
|---|---|---|
| `commands/join.ts:66` | the board, when main already has the banner. `boardBase` before it fetches main too | only shows. Every worker start runs `join` |
| `crew/kept-work.ts:20,22` | each old lane's tip and commits, one by one | only shows (`:16`) |
| `commands/record-export.ts:28` | the plan and its versions | shows. `--unjoin` deletes, but every version is compared at the write (`:78-88`) and `live` is required |
| `commands/join-tidy.ts:33` | the plan | removes plan text from main. Needs `live`, compares with the join (`:65-69`) |
| `crew/shared-lane.ts:65` | tips of the lanes and their claims | decides a start. The hub has both: claims up to 15 s old, tips up to 60 s |
| `commands/crew/continuation-plan.ts:53` | the board | cuts the next branch of a release. The later reads must see its own writes |
| `plan/revision/save.ts:113` | whether its own push landed | only for a revision of boards and files together |

`join`, `record` and `trees` are `needs: "none"` (`dispatch.ts`), so a hub read there can be of any age until that changes.

## `defaultBranch` can ask `gh`

`core/run.ts:166`, 39 calls. It asks `gh` only when `refs/remotes/origin/HEAD` is missing: Claude's cloud, or `git init` with `remote add`. The hub knows the name after the first round (`synced.main_name`, `sync/tips.ts:8`), and `mainline/load-specs.ts:88` reads it.

## Reuse

`crew/listed-branches.ts` (tips from the hub, says when a commit isn't here), `readPlansAt`, `remoteGit` (`core/remote-git.ts`), the counts in `lint/exceptions.json`.

## Tests

- First behavior: a name for `Git` that goes out only through `RemoteGit`. The compiler is the test. A case in `tests/lint-boundaries.test.ts` covers the new name.
- `kept-work` has no unit test. `shared-lane.test.ts` answers `ls-remote` by a stub and needs a hub instead (`hub-fixture.ts`).
- Real Git: 74 files, and the cap equals the list. `owner-command`, `ship-command`, `claims-live`, `pr-log` and `session-stamp-command` test decisions that run no Git themselves. Unit tests cover most of each.
- Setting the environment of `localGit` for every local call would change more than the types: `worktree add` and `merge` in a partial clone, and hooks that fetch.
