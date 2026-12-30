# Technical plan

Paths are relative to `skills/spec/tools/`. Checked at `origin/main` with 2.119.1 on 2026-12-29. The [explorer reports](research/2026-12-29-wave-1-synthesis.md) hold file and line references. Recheck them, main moves fast.

## One search for everybody

Today `board/folder-look.ts` has two paths. A full look reads a few folders per turn and remembers them in the hub table `folders`. A look with `names` reads every folder and remembers nothing. Crews pass `names: []`, which takes the second path. `--local` starts from an empty memory.

- **Looking** uses the remembered facts for named, crew and `--local` looks as well.
- **A crew that needs facts newer than a moment** asks for them once. Others that need the same join it across processes, with a hub lease like `sync <project>` and an `after` time like `Need` in `sync/keep-current.ts`.
- **Starting or claiming work** keeps its fresh check of that spec's folders. `specPaths` in `workspaces/folders.ts` uses `:(top,glob)*/docs/specs/<name>/**`, which walks the repository. Build the paths from `specRoots(path)` instead, as `editedSpecs` does. Nested roots must keep working, also when a nested folder was deleted.
- **A folder that can't be read stays unknown,** never clean. Today that state is in no table. Merged folders are not read by a full look, so their absence is no proof either.
- **History questions go together.** `gitAncestry` asks once per PR. `git rev-list <heads> --not <main>` answered 68 heads in 0.17 s instead of 7.9 s, with the same result. A missing commit fails the whole call, so filter those first.

## One spec, one read

`loadNodes` parses every spec of the checkout. `context`, `plan revise`, `card`, `doctor` and `graph` use it to answer about one. Main's documents are in the hub (`main_documents`), so relations can come from there. What the named spec needs from others is its declared relations and waits, in both directions. `loadSettings` and `workspaces/clone-hub.ts` ask Git for the origin address on every call, 17 times in one `status`. Ask once per process.

## No waiting for GitHub

`dispatch.ts` calls `bringUpToDate` before board commands. After new PR data that also runs `settle`, which can write. Commands that look start this in the background and answer. `sync/look-soon.ts` already does it for hooks, at most once a minute. Whatever passes `after` or `every: 0` (crew starts, launches) keeps waiting, because it asks for certainty.

- `observedBranches` in `sync/cloud-tips.ts` accepts only observations as new as the last attempt, so one failed round hides all cloud workers. It should use the last good observation with its time. Silence is already measured to that time.
- Session start wakes the sender when something is unsent. Claude's `SessionStart` hook matches `resume` and `compact` only. Changing `codex-hooks/hooks.json` holds the Codex release until Anton approves the hook (`gotcha-changed-codex-hooks-stop-the-codex-install`), so use its existing events.

## Cloud starts

`crew/verify-start.ts` refuses when a change of that spec is unsent (`crew/publication.ts`). `sendFirst` in `plan/send-first.ts` waits for exactly those changes and is not used there. Main is merged into the lane only with a shared branch or a merging producer (`sources` in `commands/crew/cloud-steps.ts`). Always include it. Conflicts are reported as they are today.

## Plan changes through the hub

`plan revise --apply` joins the path that ticks and notes use: `record/save-change.ts`, `record/next-group.ts`, `sync/send.ts`.

```ts
// The saved change. `basis` is what the author saw, to tell people about a clash, not to refuse.
interface RevisionIntent { spec: string; also: string[]; draft: RevisionDraft; basis: { planVersion: number }; files: { path: string; hash: string }[] }
```

- **The planner is synchronous and without Git or files.** It runs inside the hub transaction, on every read and again when sending. `decideRevision` is close to that. `prepareRevision` is not.
- **It applies to the board as it is then.** `verify` refuses on any changed input today. A change that still fits goes in. One that no longer fits (its phase is gone) is dropped with today's news and kept in `displaced_changes`. The list of kept kinds is in `sync/send.ts`.
- **Up to 500 operations.** The saved path allows 50 (`MAX_OPS`).
- **`also` specs** must count in `specOf`, `aboutSpec` and the news, which read only `spec`.
- **New phase files** go through the document delivery first. The board change waits with `complete` returning `{ wait }`, as cards do. A following preview must accept its own delivered file. `plan/revision/files.ts` calls that "Competing guidance" today.
- **The locks** go: `revisionClaims` and `clearPublished`. `publishedRevision` stays as long as older versions can leave such a marker.
- **Receipts** keep one identity per authorized change (`plan/revision/receipt.ts`). A retry must not apply twice. The saved change's marker proves arrival (`record/confirmed.ts`).
- **Older versions** don't know the new kind. Their sender keeps it and sends later changes. Name the affected spec as its `dependency` where the order matters, and add the kind to the retry list in `record/unsent.ts`. Don't raise `min_writer`: it stops every older session on the Mac. Try it against a 2.119.1 sender with a hub of its own (`gotcha-old-senders-discard-refused-ticks`).

## Telling instead of blocking

News is decided in `sessions/news-rules.ts` by comparing what a session last heard with the board, and `Authors` says who changed it. A session with a phase already hears about changed tasks. Add what a changed phase means for its worker and what a newer edit replaced. `preview.ts` stops refusing "Cannot change assigned work". A cloud worker is told through its overseer with today's `crew message`.

## Ports and enforcement

- **Two capabilities, told apart by type.** `LocalGit` can't reach the network. `localGit` in `core/local-git.ts` already sets `GIT_ALLOW_PROTOCOL=""`. `RemoteGit` is given only to sync, publication and the actions that stay live. Today both are `Git`.
- **A rule of our own** under `[lint] plugins` in `bunfig.toml`. A probe with Bun 1.5.0 caught `git.run(["push"])`, the same call on a variable named `g`, and `ls-remote` in `board/`. It bans remote Git verbs, `gh` and starting processes outside the adapter folders.
- **Reach through helpers** is checked with `tests/module-graph.ts`, as `runtime-boundaries.test.ts` does.
- **Exceptions** are a list with exact counts, like `REAL_GIT_CAP` in `tests/real-git-allowlist.test.ts`. 171 files start a process or reach outside today, about a dozen without `Runner`.
- `lint-boundaries.test.ts` copies only `bunfig.toml`, so it has to copy the plugin too.
- **What stays live:** claims, cloud starts, merges, releases, code pushes, and the sync itself.
