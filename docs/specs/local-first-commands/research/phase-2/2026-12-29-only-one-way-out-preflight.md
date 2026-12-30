# Preflight — phase 2, only one way out

Read with the [recon note](2026-12-29-only-one-way-out-recon.md). Paths are under `skills/spec/tools/` unless they start with a top-level folder.

## Findings that change the plan

1. **"Adapter folders" don't exist yet.** The goal says new code goes out "only from the adapter folders". `sync/` has 26 files of 39 that touch nothing outside, `claims/` 26 of 32, and remote verbs stand in `crew/kept-work.ts:20`, `plan/tidy-holders.ts:35` and `commands/origin-status.ts:55`. The phase has to name the folders. Everything else that goes out today is on the list.
2. **"A command reaches the remote through a helper" can't be asked of the whole import graph.** 129 of 154 files in `commands/` load a file that goes out, among them every one that reads a plan (`plan/read-plans.ts`, 34 importers). A new command that only reads the hub would fail, and its author would learn to add every command to the list. A direct import is the useful question: who imports a file that goes out, or an adapter file that leads to one. That is 137 files, 50 of them in `commands/`.
3. **The good path loads remote code too.** `sync/write-ports.ts:14` gives a command the saved changes and `gitRecordPort` together, `sync/shared.ts:46` reads the hub and builds the same port. Importing these two is what we want people to do, so the import check has to let them through.
4. **`gitCommand` returns nothing for the lists `Git.run` takes** (`core/git-process.ts:31`). The rule has to put `git` in front, or it misses every call in `git.run([...])`.
5. **An exact count in the test alone comes late.** The rule sees a whole file, so it can compare that file with the list itself. Then the hook after an edit says it at once. The test is left with what no single file shows: entries for files that are gone.
6. **A comment can switch the rule off.** No file here uses one today. `inlineConfig = false` in `[lint]` closes that for all rules.
7. **`localGitReaders` lets `gh` through on its async runner** (`core/local-git.ts:16`), as the technical plan says.
8. **Types without a caller fail `bun run unused`.** `knip.jsonc` reports exported types in production mode. Each new action needs one real caller now. It also proves the shape.

## Clean Code, Clean Architecture and SOLID against the plan

The caller is a command. It gets a `Runner`, makes a `Git` and can do anything with it. Two owners are mixed in that one type: who may look at this clone, and who may talk to the remote.

- **Interface segregation, violated, fix here.** `Git.run` (`core/git.ts:7`) gives a reader the power to push. Two types split it.
- **Dependency rule, bites.** Shipped code never imports `lint/`. The rule imports the verb list from `core/local-git.ts`, so what the type allows and what lint allows is one list.
- **Single source of truth, bites.** Which folders are adapters is needed by the rule and by the import check. It stands once, in `lint/`.
- **Open/closed, bites.** The next way out is a new program or a new verb. The rule asks "is this first word a listed local verb", so an unknown word is denied without an edit.
- **House idiom.** Exact counts that fail in both directions with words that say what to do (`tests/real-git-allowlist.test.ts:48`).
- DDD is skipped, there is no domain rule here.

## Guard blindness

- `lint-boundaries.test.ts:9` writes `bunfig.toml` alone. With a plugin path in it `bun lint` can't start and every "rejects" case could pass for the wrong reason. They look for their own words, so they'd fail loudly.
- `scripts/phase-tests.ts:56` diffs `skills` only. The checks stand in files `ARCHITECTURE` names, so `lint/` alone is covered.
- The rule can't see a list held in a variable, or a runner passed on. The import check covers the first where the variable is in a file that goes out. The second stays open until phase 7.

## Amended plan

**A. Two Git types** (task 2.5)
1. `core/local-git.ts`: `LOCAL_VERBS`, `LocalVerb` and `LocalGit` with `run(verb, words, options)` and `out(…)`. Git's own options are `options.git`. `localGitAt(cwd, runner)` builds it on `localGit`, so the network stays off through the environment too. The async runner of `localGitReaders` refuses other programs.
2. `core/remote-git.ts`: `RemoteGit` with `push`, `fetch` and `listRefs`, no `run`. `remoteGit(git)` wraps a `Git`, so callers can move one by one.
3. One caller moves to each: `leasePushRun`, `bringCommit` and one `ls-remote` for the remote one, one reader in `board/` for the local one. Their argument lists stay the same.

**B. The rule** `spec-driven/one-way-out` (tasks 2.1, 2.2)
1. `lint/one-way-out.ts` finds three things: remote Git, `gh`, and starting a process. It looks at every list that is written out, wherever it stands, and at `Bun.spawn`, `Bun.spawnSync`, `` Bun.$`…` ``, `node:child_process` and the global `fetch`. In `.run([…])` and `.out([…])` a first word that is no listed local verb counts as another program.
2. Adapters are free: `sync/`, `publish/`, `runtime/claude/`, `runtime/codex/`, and the files `core/{run,run-in-terminal,remote-git,remote-push,bring-commit}.ts` and `record/ref.ts`. Everything else is on the list. Tests are left out.
3. `lint/exceptions.json`: file → a count for each kind and a reason. The rule reports a file whose count differs, in both directions.
4. `bunfig.toml` loads it, `inlineConfig = false`, `tsconfig.json` includes `lint/`. The two tests that copy `bunfig.toml` copy the plugin.

**C. The import check** (task 2.3), in `runtime-boundaries.test.ts` or beside it: every file outside the adapters that directly imports a file that goes out, or an adapter file that leads to one, is on the list with its exact number of such imports. `sync/write-ports.ts` and `sync/shared.ts` are free to import. The same test fails on entries for files that are gone or have no reason.

**D. `AGENTS.md`** (task 2.4): one short paragraph.

**First test:** `lint-boundaries.test.ts`, `board/look.ts` with `g.run(["push"])` fails with a message that names `RemoteGit`. Today it exits 0.

## Defaults applied

- The adapters are the folders and files in B2.
- The import check asks about direct imports, not about everything a file loads.
- The rule leaves `scripts/` and `tests/` alone. They never ship as commands.
- The number may be raised in a diff with a reason, as `REAL_GIT_CAP` allows. Nothing compares with `main`.

## Forks for you

None.
