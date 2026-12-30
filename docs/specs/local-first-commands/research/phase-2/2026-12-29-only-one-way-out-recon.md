# Recon — phase 2, only one way out

One wave of two explorers plus probes with Bun 1.5.0, on `586df45cd`. Paths are under `skills/spec/tools/` unless they start with a top-level folder.

## The seam

A command gets a `Runner` (`core/run.ts`), wraps it with `gitAt` (`core/git.ts:11`) and calls `run`/`out` with any words. So `git.run(["push"])` compiles anywhere. Lint stops it only in the folders of `bunfig.toml`, and only when the variable is called `git`, the method is `out`, or the list starts with `"git"`.

**What goes out today** (shipped code, parsed, not grepped)

| Shape | Count | Example |
|---|---|---|
| Remote Git list written straight into `.run`/`.out` | 37 | `plan/tidy-holders.ts:35` |
| Remote Git list elsewhere: wrapper argument, `yield`, constant, `["git", …]` | 5 | `sync/fetch.ts:69`, `publish/snapshot.ts:64,70`, `core/bring-commit.ts:5`, `sync/read-copies.ts:15` |
| Spread of `FETCH_COMMITS` | 6 | `record/ref.ts:81` |
| List that starts with `"gh"` | 8 | `pr/gh.ts:38`, `pr/release-github.ts:17` |
| `Bun.spawn`, `Bun.spawnSync` | 13 | `sync/start-sender.ts:15` |
| `node:child_process` | 1 | `trees/prune-background.ts:2` |
| `ps`, `lsof`, `osascript`, `open`, `claude`, `codex` through a runner | ~18 | `workspaces/process-owner.ts:30` |
| Global `fetch(…)` | 1, to localhost | `commands/page.ts:115` |

Remote verbs in use: 9 `push`, 13 `fetch`, 20 `ls-remote`. No `pull`, `clone` or `remote update`.

**Harmless look-alikes:** `close/points.ts:110` returns `["push"]`, the name of our own command. 21 `["remote", …]` lists only read settings. `.run` is also SQLite's and a command's. `fetch` is also a parameter and a port method. `Bun.$.escape` starts nothing. `["claude", "codex"]` is a list of hosts.

**No folder is a pure adapter.** `sync/` has 8 of 39 files that reach out, `publish/` 8 of 35, `claims/` 3 of 32, `pr/` 5 of 41. Remote verbs also stand in 8 files of `crew/`, 4 of `plan/`, 2 of `trees/` and `commands/origin-status.ts`.

**Behind helpers.** 41 files hold a remote verb or `gh`. 129 of the 154 files in `commands/` load one of them (138 with `core/run.ts`, whose `defaultBranch` can ask `gh`). They get there through 131 different modules outside `commands/`, 306 imports. Only 43 imports in `commands/` lead straight to one of the 41, and 180 in all shipped code. So "loads it" marks nearly every command, also those that only read the hub.

## Binding and inherited

- Binding ([D5], [D8], technical.md): deny by default, one named path, exact counts that only go down, `LocalGit` without push and fetch, `RemoteGit` with named actions and no `run`, a list with reasons. The message names the port to use. Callers move in phase 7.
- Open here: which folders count as adapters, what the list is keyed by, how the helper check decides "reaches".

## Reuse

- `gitCommand` (`core/git-process.ts:30-40`) skips Git's own options. It returns nothing unless the list starts with `git`, so `Git.run` lists need that word added. It loads only `node:fs` and `node:path`.
- `tests/module-graph.ts` and `importScanner` (`tests/real-git/scan.ts:22`): 132 ms for all 1079 files.
- `REAL_GIT_CAP` (`tests/real-git-allowlist.test.ts:48-54`) and `tests/real-git/debt-lock.ts:49-63` are the exact-count checks there are. Both fail in both directions with words that say what to do.
- `NETWORK`, `NOTHING_ELSE`, `PUSH_WITH_HOOKS` and `PushOutcome` in `core/remote-push.ts`.
- `// @ts-expect-error` with a reason in `tests/hub-change.test.ts:20` is how types are tested. `bun check` covers tests.

## Traps found

- The plugin works as TypeScript and can import JSON. `context.filename` is absolute, `context.cwd` the root. Linting one file took about 20 ms with and without it, the hook allows 1.8 s.
- Two tests build a project from `bunfig.toml`: `tests/lint-boundaries.test.ts:9` and `tests/contributor-hooks.test.ts:48-50`. Both need the plugin and what it imports.
- `contributor-hooks.test.ts:124-139` expects one finding for each of three files in three lines. A second finding for `Bun.spawn(["git"])` in `crew/rules/` pushes a file out.
- `lint-boundaries.test.ts:98` wants `Bun.spawn` in `core/git.ts` to stay legal.
- `knip` doesn't see `lint/` and reports exported types without a production caller. `tsconfig.json` has to include `lint/`.
- `scripts/phase-tests.ts:56-57` looks for changes under `skills` only. A change to `lint/` alone still runs `ARCHITECTURE`, so the list has to be checked there.
- Shipped code can't import from `lint/` (`tests/packaged-imports.test.ts`). `lint/` can import shipped code.
- The async runner of `localGitReaders` doesn't refuse other programs. All its callers in `board/load.ts` start `git`, so refusing is safe.
- Remote calls also run through `AsyncRunner` (`sync/fetch.ts:104`, `sync/main-folder.ts:73`, `trees/place-system.ts:48`) and through a generator (`publish/snapshot.ts:64`). A synchronous `RemoteGit` doesn't cover those yet.

**Local verbs in use:** rev-parse, merge-base, log, symbolic-ref, remote, rev-list, cat-file, diff, commit-tree, show, diff-tree, worktree, update-ref, ls-tree, branch, for-each-ref, status, write-tree, ls-files, add, merge, reset, mktree, check-attr, update-index, hash-object, reflog, config, read-tree, check-ref-format, check-ignore, show-ref, var, merge-tree. About 72 calls put Git's own options first: `--no-replace-objects` 39, `--no-optional-locks` 14, `--literal-pathspecs` 13, `-c` 7, `-C` 6.

## Testing estimate

- **First test:** in `tests/lint-boundaries.test.ts`, a new file `board/look.ts` with `g.run(["push"])` fails with a message that names `RemoteGit`. The same through `--no-replace-objects` first, `ls-remote`, `["gh", …]` and `Bun.spawn`. Command: `bun test ./skills/spec/tools/tests/lint-boundaries.test.ts`. Expected failure: exit 0 and no finding, because no rule covers `board/`.
- **Setup gap:** the `lint()` helper there has to bring the plugin along.
- **The list:** a listed file with one more call fails, with one fewer fails too, a listed file that is gone fails.
- **Types:** `// @ts-expect-error` for `push` on `LocalGit` and `run` on `RemoteGit`.
- **`localGitReaders`:** `gh` through its async runner is refused and never started. A stub runner is enough.
- **Size:** `core/git.ts` 100 lines, `core/run.ts` 183, `runtime-boundaries.test.ts` 235 and near the cap, so the helper check wants a file of its own that `ARCHITECTURE` names.
