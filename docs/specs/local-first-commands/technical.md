# Technical plan

Paths are relative to `skills/spec/tools/`. Checked at `origin/main` with 2.119.1 on 2026-12-29. The [explorer reports](research/2026-12-29-wave-1-synthesis.md) hold file and line references. Recheck them, main moves fast.

## One search for everybody

Today `board/folder-look.ts` has two paths. A full look reads a few folders per turn and remembers them in the hub table `folders`. A look with `names` reads every folder and remembers nothing. Crews pass `names: []` or `names: [spec]` (`observe-board.ts`), and both take the second path. `--local` starts from an empty memory. `names` means two things there, which specs and how fresh. Tell them apart.

- **Looking** uses the remembered facts for named, crew and `--local` looks as well. Without session data (`--local`, or no app can be asked) `changedSince` takes every folder for changed. A look that only shows takes just its turns then.
- **Folders take turns across processes.** The remembered path reads changed folders and at most two waiting ones per look (`turnsNow` in `workspaces/folder-rules.ts`). Two crews that look at once pick the same ones. Take the turn in the hub before reading, with `takeLease` and `processGone`, so a turn whose process died is free again. No shared search is needed on top: the only look that asks for facts newer than a moment is `secondLook`, and that is the start check below.
- **Overlapping looks both count.** Today a look that began later makes the earlier one's whole write void (`isHeld` in `rememberFolders`, `hub/change.ts`), so with six crews nearly nothing is remembered. The rows are already ordered one by one by `checked_at`. Keep the lease only for removing folders that are gone.
- **One slow folder can't fail the look.** The remembered path answers `ok: false` for the whole look when one folder times out (`timeout && !scope` in `workspaces/scan.ts`). That is what #191 fixed for named looks. Keep the others' answer and mark that folder unknown.
- **A new commit on main costs the same with any number of folders.** `mergeBaseOf` asks Git again for every folder whenever main moved. Ask once which remembered merge bases can have changed: only those of branches that contain one of main's new commits.
- **Starting or claiming work** keeps its fresh check, for the spec and those that share files with it, as `scanNames` in `board/load.ts` does today. One status per folder covers all of them. `specPaths` in `workspaces/folders.ts` uses `:(top,glob)*/docs/specs/<name>/**`, which walks the repository. Build the paths from `specRoots(path)` instead, as `editedSpecs` does. Nested roots must keep working, also when a nested folder was deleted.
- **A folder that can't be read stays unknown,** never clean. Today that state is in no table, so `folders` needs a column for it (`hub/schema.ts`, `hub/change.ts`). Store when the read failed and let it count only while that is newer than `checked_at`, because an older version reads the folder and doesn't clear the column. Merged folders are not read by a full look, so their absence is no proof either.
- **History questions go together.** `gitAncestry` asks once per PR. `git rev-list <heads> --not <main>` answered 68 heads in 0.17 s instead of 7.9 s, with the same result. A missing commit fails the whole call, so filter those first.

## One spec, one read

`loadNodes` parses every spec of the checkout. `context`, `plan revise`, `card`, `doctor` and `graph` use it to answer about one. A narrow load exists: `nodesAround` in `plan/revision/view.ts` takes the spec from this checkout and the others from main (`main_documents`), for `plan show`. It still lists every spec. Move it to a shared place, narrow it and use it everywhere. The one new part is a cheap answer to "who links to me". `boardGraph` stays apart, because it knows only the board. What the named spec needs from others is its declared relations and waits, in both directions. `loadSettings` and `workspaces/clone-hub.ts` ask Git for the origin address on every call, 17 times in one `status`. `askOriginOnce` (`core/ask-origin-once.ts`) answers once per command, and only `finish` uses it. Wrap the runner where a command begins, not per process: the coordinator lives long.

`markRequiredChecks` in `graph/nodes.ts` looks at all loaded specs, so a narrow load can change its answer. Compare the full and the narrow load on a fixture with links in both directions and required checks.

## No waiting for GitHub

`dispatch.ts` calls `bringUpToDate` before board commands. After new PR data that also runs `settle`, which can write. Commands that look or save start this in the background and answer.

Say what each command needs in one place: replace the `board` predicate in `dispatch.ts` with `none`, `hub` or `fresh`. `fresh` is for claims, launches, crew starts, merges, releases and pushes. Ticks, notes, questions, owner and card edits save in the hub, so they are `hub`. Don't derive it from `onlyLooks`: that answers who may write, and it leaves `context` out. `context` refreshes on its own path (`commands/context.ts`, `context/pick-up.ts`), which changes too.

Hooks already do this: `sync/look-soon.ts` starts a look at most once a minute. Whatever passes `after` or `every: 0` (crew starts, launches) keeps waiting, because it asks for certainty.

- `observedBranches` in `sync/cloud-tips.ts` accepts only observations as new as the last attempt, so one failed round hides all cloud workers. Drop that condition and answer with the time of the last good round, from the same query as `pushedBranch`, which already does. Silence is already measured to that time.
- Session start wakes the sender when something is unsent. Claude's `SessionStart` hook matches `resume` and `compact` only. Changing `codex-hooks/hooks.json` holds the Codex release until Anton approves the hook (`gotcha-changed-codex-hooks-stop-the-codex-install`), so use its existing events.

## Starts

**Unsent changes hold every start today, not only cloud ones.** `unpublishedPlan` (`crew/worker-progress.ts`) is asked four times on the way: when a crew picks (`publishedWork` in `commands/crew/tick-selection.ts`), in the second look, and in `verifyStart` when the lane is published and again when the worker's branch is cut. Local claims use `verifyStart` too (`commands/take-claim.ts`). After phase 6 every plan change would hold its own spec for a while. Anton cut exactly that block.

- Send first, then read the board, pick and verify. `selectWork` works on a board that was read before, so the sending is a step of its own (`commands/crew/send-before-start.ts`), called before the read in `crew-board.ts` and before `firstLook` in `launch-worker.ts`. `sendFirst` in `plan/send-first.ts` waits for named changes. It matches `args.spec` only, while the hold uses `affectsSpec` (`close/board.ts`), which also counts cards. Use one predicate for both, from the kind's row.
- **What was sent is what this start depends on.** Later questions in the same start ask only about that. A change saved meanwhile goes out as news. The comparison with the picked facts still sees a change to this very phase.
- `verifyStart` stays a check without network.
- The readiness in `plan show` and previews (`preview-crew.ts`) can't send. A change that can simply be sent doesn't count as a hold there.
- A change that was denied keeps today's message. One that waits for a release stays exempt, as in `crew/publication.ts`.
- Completion and release (`crew/completion.ts`, `crew/read-release-contents.ts`) keep the strict question.
- Waiting takes up to 25 s when the sender just pushed (`LEAVE_MS`).

**A phase whose file isn't on GitHub.** `briefFor` refuses when the start commit lacks the phase's file, after the claim and the lane are on origin. `phase add` can cause that today. Take the text from this computer or from main, else make the brief from the board and say that the guidance isn't written yet.

**Main in the worker's branch.** Main is merged into the lane only with a shared branch or a merging producer (`sources` in `commands/crew/cloud-steps.ts`). Always include it, with two differences from the sources there are now:

- `changedRefs` refuses the start when a source moved on origin between preparing and cutting. Six overseers land documents on main all the time. Main is merged and not pinned. The claim, the lane and the shared branch stay pinned.
- A conflict with main refuses the start. Where the start doesn't need main's code, it goes on from the lane as today, and the brief tells the worker which files conflict. Where it does, the refusal stays as it is.

## Plan changes through the hub

`plan revise --apply` joins the path that ticks and notes use: `record/save-change.ts`, `record/next-group.ts`, `sync/send.ts`.

```ts
// The saved kind is called `revise`. `request` is today's `revisionKey`: the same authorized preview, once.
// `seen` is what the author saw: the board commit and the waiting changes on top. It is there to tell people about a
// clash, not to refuse. `added` are the numbers and file names given when it was saved. `outside` are the phases of
// plans in files that its waits name.
interface RevisionIntent { spec: string; also: string[]; draft: RevisionDraft; request: string;
  seen: { tip: string; after: string[] }; added: { spec: string; id: string; file: string }[]; outside: WaitTarget[] }
```

- **The planner is synchronous and without Git or files.** It runs inside the hub transaction, on every read and again when sending. `decideRevision` is close: it also takes `nodes` and a wait graph built from every spec's files. It uses them to refuse retiring a phase that another spec's guide or file plan still names. That is checked once at the preview, as today. The replay takes the board's waits and, for plans in files, the phases the preview resolved (`outside`). Without those a wait on a file plan is refused as unresolved.
- **Where it lives:** `plan/revision/replay.ts`, a public entry beside `save.ts` (`bunfig.toml` and `runtime-boundaries.test.ts` list them), registered in `plan/intents.ts` like ticks and cards. Not in `PLAN_INTENTS`: `plan/revision/changes.ts` imports that, and the lint refuses the cycle. It can't use `authority.ts` for the same reason.
- **It applies to the board as it is then.** `verify` refuses on any changed input today. A change that still fits goes in. One that no longer fits (its phase is gone) is dropped with today's news and kept in `displaced_changes`. It is all or nothing, and the news names the operation that no longer fits.
- **Up to 500 operations.** The saved path allows 50 (`MAX_OPS`).
- **One row for each kind** (phase 4a). What a kind needs is spread over three planner maps in `plan/intents.ts`, the retry list inside SQL (`record/unsent.ts`), the kept-when-dropped list (`sync/send.ts`), `changeWords`, one global `MAX_OPS`, and three answers to "which spec is this about" (`specOf`, `aboutSpec`, `affectsSpec`). Forgetting one fails silently: a dropped revision would be deleted, or shown as `[object Object]`. The rows are plain data in `record/change-kinds.ts`, because `record/unsent.ts` may not reach planners or Git. Type the planner maps by the same names, so a kind without a row doesn't compile. `also` specs count in all three answers.
- **Numbers of new phases are given when it is saved.** `addEdit` takes the next free number each time it runs. Replayed after a teammate added a phase, yours gets another number, its text sits under the old file name, and tasks moved to "8" land in the teammate's 8. Save the numbers. If one is taken by then, the change has no place any more. `phase add` has the same fault. Saved arguments must match exactly, so an older version can't read an added field: give it a new kind with its own row.
- **Tasks that were finished meanwhile stay where they are.** `moveRemainingTasks` saves the task ids it saw. The replay moves those still open, and later ones don't come along. Without this one tick throws the whole revision away. When its phase was to be retired and a new task is open there, the change no longer fits.
- **New phase files stay files,** as `phase add` does (`writeProse` in `plan/record-plan.ts`): save the board change, write the template here, and the agent fills it in and publishes it. Until then it holds nothing but placeholders. A cloud start goes on without it (see Starts). The board push then carries no documents and needs no hooks. Board plans no longer go through `publicationFiles`: it refuses the next revision when a file is missing here or already there.
- **Plans that are still in files** have no board change to save. They keep today's direct path (`!names.length` in `plan/revision/save.ts`), and so does a revision that mixes both.
- **The locks** go in phase 5a: `revisionClaims`, `clearPublished` and the `claims` of `prepareRevision`. `publishedRevision` stays as long as older versions can leave such a marker.
- **Receipts** keep one identity per authorized change (`plan/revision/receipt.ts`). The marker is random per save, so it proves that a row arrived and not that two rows are one request. The waiting row is gone once it lands, and `lastRevision` holds only the newest. So look for a landed `request` in the board's history first, as `receipt.ts` does, then for a waiting or displaced one in the saving transaction. When the hub's board moved between the two, look again. No new table. Don't call the field `key`: `changeWords` prints that one as the command's name.
- **Older versions** don't know the new kind. Their sender keeps it and sends later changes, so an older revision could land on top of a newer edit. `dependency` can't help, because it is the old sender's own code. Do what cards do (`commandForCard` in `cards/intents.ts`): while a revision of a spec waits, later plan edits of it are saved as `behindRevision` with `{ spec, command, args }` and replayed by that command's own planner. An edit that an old session saves can still go first, and then what arrives last counts. An old crew starts nothing on that spec until a newer sender has delivered (`publication` calls an unknown kind blocked). Don't raise `min_writer`: it stops every older session on the Mac. Try it against a 2.119.1 sender with a hub of its own (`gotcha-old-senders-discard-refused-ticks`).

## Telling instead of blocking

News is decided in `sessions/news-rules.ts` by comparing what a session last heard with the board, and `Authors` says who changed it. A session with a phase already hears about changed tasks. `PhaseHeard` (`sessions/board-now.ts`) leaves out the title, the outcome, the kind, the gate, shared files and the reasons, and it mixes the three kinds of wait. The comparison itself is `planChanges` in `plan/plan-diff.ts`, which doesn't know most of them either. Add them in both, or a phase in progress changes and nobody hears. Rows stored before the update must not turn into false news.

**A clash.** What arrives last counts. That is not always what was typed last: a Mac that was offline for an hour delivers an older edit on top. When a saved change lands, walk the versions between `seen` and the landed commit (`history.versions`, with markers) for changes to the same field that its author had not seen. Their own and those in `after` don't count. If there is one, its author is told what they replaced. Hand-off notes do this in `sync/note-stands.ts` with `BasedOn`, only there it decides who wins. Work it out where the landing is read and store the news in `storeStep`, before the row is deleted. The words go in a rules file of their own (`sessions/clash-rules.ts`). News keeps only digests, so the words come from that history. Whoever was replaced hears it as a changed phase, with the old words too.

Since phase 5a the preview refuses nothing because of who works there, and saving takes no locks. `commands/who-works-there.ts` reads the workers and claims from the hub after a confirmed save and tells the author. For a cloud worker it prints `crew message` for that crew's overseer, and names the overseer for anybody else. When somebody can't be read, the change stays saved.

What a session heard is in `sessions/heard-phases.ts`. New facts are in `details`, which counts only when both sides have it. A new one needs another `HEARS` in `sessions/listeners.ts` ([why](../_ledger/gotcha-a-new-fact-in-the-news-needs-a-new-stamp.md)). A tick or note between preview and apply still refuses with "Reviewed inputs changed", until the replay above.

## Ports and enforcement

- **Two capabilities, told apart by type.** `LocalGit` and `RemoteGit` are the only two names. Today both are `Git`, whose `run` takes any words, so `run(["push"])` compiles and two types of the same shape would be one. `LocalGit.run` takes a listed local verb, its words, and Git's own options (`-c`, `--no-optional-locks`) apart: about 60 calls put those first today. `RemoteGit` has named actions such as `push`, `fetch` and `listRefs`, and no `run`. It is given only to sync, publication and the actions that stay live. The types come in phase 2, so the lint message can name them.
- `localGit` in `core/local-git.ts` already sets `GIT_ALLOW_PROTOCOL=""` and refuses other programs. Since phase 2 the async runner of `localGitReaders` refuses them too.
- **A rule of our own** under `[lint] plugins` in `bunfig.toml`. A probe with Bun 1.5.0 caught `git.run(["push"])`, the same call on a variable named `g`, and `ls-remote` in `board/`. It bans remote Git verbs, `gh` and starting processes outside the adapter folders. It skips Git's own options as `gitCommand` in `core/git-process.ts` does, or it misses the fetch in `commands/origin-status.ts`.
- **Reach through helpers** is checked in `tests/one-way-out.test.ts`: a command's imports to a file that goes out, stopping at the modules that read or save in the hub ([doors](ledger/decision-doors-of-the-one-way-out.md)). Commands are listed by name.
- **Exceptions** are a list with exact counts, like `REAL_GIT_CAP` in `tests/real-git-allowlist.test.ts`. The lint rule compares each file with its own number. `one-way-out.test.ts` checks the list itself and runs in every `verify`. 171 files start a process or reach outside today, about a dozen without `Runner`.
- `lint-boundaries.test.ts` and `contributor-hooks.test.ts` copy `bunfig.toml` into a temporary project, so both have to copy the plugin too. `tsconfig.json` has to include `lint/`.
- **What stays live:** claims, cloud starts, merges, releases, code pushes, and the sync itself.
