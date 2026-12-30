# Technical plan

Paths are relative to `skills/spec/tools/`. Checked at `origin/main` with 2.119.1 on 2026-12-29. The [explorer reports](research/2026-12-29-wave-1-synthesis.md) hold file and line references. Recheck them, main moves fast.

## One search for everybody

Today `board/folder-look.ts` has two paths. A full look reads a few folders per turn and remembers them in the hub table `folders`. A look with `names` reads every folder and remembers nothing. Crews pass `names: []` or `names: [spec]` (`observe-board.ts`), and both take the second path. `--local` starts from an empty memory. `names` means two things there, which specs and how fresh. Tell them apart.

- **Looking** uses the remembered facts for named, crew and `--local` looks as well. Without session data (`--local`, or no app can be asked) `changedSince` takes every folder for changed. A look that only shows takes just its turns then. Since phase 7a no look takes turns, and one that only shows leaves other folders that changed as well. The process behind it reads both (`board/catch-up.ts`, [why](ledger/decision-waiting-folders-are-read-behind.md)).
- **Folders take turns across processes.** The remembered path reads changed folders and at most two waiting ones per look (`turnsNow` in `workspaces/folder-rules.ts`). Two crews that look at once pick the same ones. Take the turn in the hub before reading, with `takeLease` and `processGone`, so a turn whose process died is free again. No shared search is needed on top: the only look that asks for facts newer than a moment is `secondLook`, and that is the start check below.
- **Overlapping looks both count.** Today a look that began later makes the earlier one's whole write void (`isHeld` in `rememberFolders`, `hub/change.ts`), so with six crews nearly nothing is remembered. The rows are already ordered one by one by `checked_at`. No look needs a lease of its own: it removes only rows it saw and that Git no longer lists. The first two waiting folders are read once in 15 s for the whole clone, or six crews would still read six times as many.
- **One slow folder can't fail the look.** The remembered path answers `ok: false` for the whole look when one folder times out (`timeout && !scope` in `workspaces/scan.ts`). That is what #191 fixed for named looks. Keep the others' answer and mark that folder unknown.
- **A new commit on main costs the same with any number of folders.** `mergeBaseOf` asks Git again for every folder whenever main moved. Ask once which remembered merge bases can have changed: only those of branches that contain one of main's new commits.
- **Starting or claiming work** keeps its fresh check, for the spec and those that share files with it, as `scanNames` in `board/load.ts` does today. One status per folder covers all of them. `specPaths` in `workspaces/folders.ts` uses `:(top,glob)*/docs/specs/<name>/**`, which walks the repository. Build the paths from `specRoots(path)` instead, as `editedSpecs` does. Nested roots must keep working, also when a nested folder was deleted.
- **A folder that can't be read stays unknown,** never clean. Today that state is in no table, so `folders` needs a column for it (`hub/schema.ts`, `hub/change.ts`). Store when the read failed and let it count only while that is newer than `checked_at`, because an older version reads the folder and doesn't clear the column. Merged folders are not read by a full look, so their absence is no proof either.
- **History questions go together.** `mergeBaseOf` asked once per folder (`gitAncestry`, which this plan named first, runs at most once per board). `git rev-list <heads> --not <main>` answered 68 heads in 0.17 s instead of 7.9 s, with the same result. A missing commit fails the whole call, so filter those first.

## One spec, one read

Built in phase 3. `loadSpecsAround` and `loadEverySpec` (`mainline/load-specs.ts`) read main's documents in the hub with the files edited here laid over them ([why](ledger/decision-one-set-of-documents.md)). `loadNodes` parses every spec on disk and is only the way back when there is no main to read.

`graph/around.ts` decides which specs belong to an answer: what the named spec points at, who points at it, who waits for a check of any of them, and who shares its files. The candidates come from a text search in the hub and from the waits on the board, so no table keeps links. A random comparison with the full load runs in every `verify`.

`runForSession` wraps the runner in `askOriginOnce`, so a command asks each folder once which project it is. Commands take the runner from there. The settings file is read again on purpose: publication checks it a second time.

## No waiting for GitHub

Each command says what it `needs`: `none`, `hub` or `fresh` ([why](ledger/decision-showing-and-starting-ask-different-questions.md)). `hub` answers from what was heard last, and `sync/look-soon.ts` starts a look behind it, at most once a minute. `fresh` waits: claims, launches, crew starts, merges, releases and pushes. Whatever passes `after` or `every: 0` keeps waiting too. PRs are settled onto the board by a process that the round starts.

`context` reads claims, branches and saved copies from the hub (`context/on-origin.ts`), and says what is still on its way ([why](ledger/decision-origins-list-is-not-its-commits.md)). Claims of ended sessions are noted as closings, and the sender gives them back. "Stopped here" needs claims under three minutes old, else it says "last worked here".

- A failed round no longer hides cloud workers: `cloudReader` asks `pushedBranch` for each. One whose time is up isn't handed over by a branch read before that. Silence at Codex counts to the last look that got an answer, and a crew's look remembers how far that was (`cloudReadAt`).
- Session start and prompts start a look for the project of the session's spec, or of its folder, and the look wakes the sender. Claude's hook also matches `startup`. Changing `codex-hooks/hooks.json` holds the Codex release until Anton approves the hook (`gotcha-changed-codex-hooks-stop-the-codex-install`), so use its existing events.

## Starts

Built in phase 5. The [council note](research/phase-5/2026-12-29-cloud-starts-send-first-council-plan.md) has the reasons.

**Unsent changes.** `sendBeforeStart` (`commands/crew/send-before-start.ts`) runs before a crew with room, `crew launch` or a woken worker reads the board. It notes the changes there are for the spec and the specs it waits for (`affectsSpec`, cards too, all changes for the whole board's crew), waits for exactly those and answers with the ones that stayed. Up to 25 s (`LEAVE_MS`).

- Only the first look judges, and only what stayed. When it passed, nothing older is left, so the second look, the publish, the cut and the worker's claim don't ask. Nothing about this is stored.
- `verifyStart` stays a check without network. It compares published facts: this phase, its owner, branch and producers. A change of those that lands still stops the start, and the next tick tries again. Other phases are not in the facts.
- `placeWorker` notes the published plan, because the claim compares with that.
- The preview can't send. Only a change that is denied or waits for something on the board holds there (`stuckOn`).
- Completion and release (`crew/completion.ts`, `crew/read-release-contents.ts`) keep the strict question.
- Documents that wait to be published still hold a start (`pendingDocumentWork` in `crew-launcher.ts` and `tick-crew.ts`), also when they are saved while the folder is made. Unchanged.

**A phase whose file isn't on GitHub.** `phaseText` (`crew/phase-text.ts`) takes the first text somebody wrote: the start commit, the overseer's folder, origin's main. An untouched template doesn't count. Without any, the brief has the board's tasks and says that the guidance isn't written yet.

**Main in the worker's branch.** `prepareCloudBranch` always merges it last and doesn't pin it. A conflict goes to the worker with the files named, unless the start needs main's code (`missingCode`, or a producer waited for as deployed). `origin/main` is shared by all worktrees, so its pin is tried twice.

## Plan changes through the hub

`plan revise --apply` joins the path that ticks and notes use: `record/save-change.ts`, `record/next-group.ts`, `sync/send.ts`.

Built in phase 6: saving, delivery, the numbers and the news about clashes (below).

```ts
// plan/revision/saved-revision.ts, saved as kind `revise`. `steps` are the operations of the draft with their tasks named by id
// and new phases with the number and file they got (`plan/revision/steps.ts`). `request` is `revisionKey` of the reviewed
// preview and also the marker of the change. `filePlans`: the phases in files that its waits name.
interface SavedRevision { spec: string; also: string[]; steps: Step[]; order?: unknown[]; request: string; filePlans: ... }
interface Step { change: {...}; phases?: { id, file }[]; tasks?: string[] }
```

- **Two functions.** `bindSteps` reads a draft on the plan its author sees and is strict. `applySteps` applies steps to any later board and is forgiving. The preview shows what `applySteps` made. "Remaining tasks" and split positions only mean something at the preview.
- **The planner** (`savedRevisionPlan`) knows no Git, files or hub, and a test checks that. Guides and plans in files that name a retired phase are checked once, at the preview. It is registered in `plan/intents.ts`, not in `PLAN_INTENTS`.
- **It applies to the board as it is then.** Finished tasks stay where they are. The author reads that in the answer when it happened before the save. One that finishes later is news to them (*A clash*). A task that is gone, or a retired phase with a new open task, refuses with the number and name of the step. All of it stays in `displaced_changes`. A spec whose part has nothing left is skipped.
- **A release that holds is no refusal.** The plan answers with its changes and `hold`. People here see them, and the sender waits.
- **Once.** The marker is the request. `saveOnce` looks for it among waiting and displaced changes in the saving transaction, and `landedAt` (`save-here.ts`) in the board's history before that. When the board moved in between, it looks again. Landed phases are never compared with the preview.
- **Numbers.** `phase add` and `phase split` save theirs in the transaction (`addPlaced`, `splitPlaced`). When one is taken by then, the change is kept here, and so is every later one that was meant for that phase (`taken` in `nextGroup`).
- **`ifText`** is checked when somebody applies, and is not saved.
- **New phase files stay files.** `writtenProse` writes the template here. Only a revision that mixes both kinds of plan still publishes it with the rest (`publicationFiles`).
- **Older versions** skip a kind they don't know and send what comes later. While a `goesFirst` kind waits, every later change that names one of its specs is stored as `behindPlanChange`. `unsentIn` and `displacedChanges` take the envelope off, so nobody else knows it. Don't raise `min_writer`.
- **`made_on`** on `unsent` holds the documents a change touches as its author saw them, and their board. Every kind has it. The sender reads it to tell people what a change replaced.
- **New plans and session documents** (built in phase 6a) are the kinds `newPlan` (`plan/saved-new-plan.ts`) and `session` (`sessions/registration.ts`). A plan that finds somebody else's is kept whole with all that was saved for it ([why](ledger/decision-a-new-plan-is-lost-whole-or-not-at-all.md)). The first write of a project's board waits for origin (`plan/save-or-begin.ts`). `session end` only notes, and the sender removes the document.
- **Plans that are still in files** have no board change to save. They keep today's direct path (`!names.length` in `plan/revision/save.ts`), and so does a revision that mixes both.
- **The locks** go in phase 5a: `revisionClaims`, `clearPublished` and the `claims` of `prepareRevision`. `publishedRevision` stays as long as older versions can leave such a marker.

## Telling instead of blocking

News is decided in `sessions/news-rules.ts` by comparing what a session last heard with the board, and `Authors` says who changed it. A session with a phase already hears about changed tasks. `PhaseHeard` (`sessions/board-now.ts`) leaves out the title, the outcome, the kind, the gate, shared files and the reasons, and it mixes the three kinds of wait. The comparison itself is `planChanges` in `plan/plan-diff.ts`, which doesn't know most of them either. Add them in both, or a phase in progress changes and nobody hears. Rows stored before the update must not turn into false news.

**A clash.** What arrives last counts. That is not always what was typed last: a Mac that was offline for an hour delivers an older edit on top. Only the sender knows what the author had seen, and only the commit reaches both computers.

- `plan/replaced-rules.ts` compares three versions: `made_on`, the board under the change, and the result. A part clashes when the board has neither what the author saw nor what the change says. Waits are compared one by one, because two people can add one each. Phases that came or went are no other order.
- `sync/who-is-told.ts` asks it for each change right before the push. It reads history only to name who had changed that part last, and leaves out the author's own earlier changes. A revision's `made_on` starts at its preview.
- The commit carries one `Spec-Told` trailer for each session, with its whole sentence. `storeStep` stores it as a `change-replaced` event where that session listens. `newsWrittenFor` shows it once.
- What a revision left out because it was finished (`said`) goes the same way. What was finished between the preview and the save is told twice, in the answer and as news.
- An older sender writes no trailer, so then nobody is told. Neither is a session that never followed a spec.

Since phase 5a the preview refuses nothing because of who works there, and saving takes no locks. `commands/who-works-there.ts` reads the workers and claims from the hub after a confirmed save and tells the author. For a cloud worker it prints `crew message` for that crew's overseer, and names the overseer for anybody else. When somebody can't be read, the change stays saved.

What a session heard is in `sessions/heard-phases.ts`. New facts are in `details`, which counts only when both sides have it. A new one needs another `HEARS` in `sessions/listeners.ts` ([why](../_ledger/gotcha-a-new-fact-in-the-news-needs-a-new-stamp.md)).

## Claims through the hub

Built in phase 7aa. The [council note](research/phase-7aa/2026-12-30-claims-here-first-council-plan.md) has the reasons.

- `takeUnsent` decides in one hub transaction and writes a row of `unsent_claims`. `sync/send-claims.ts` brings it to origin, first in the sender's loop, and moves it to `claims`. The view `claims_now` shows both. Older versions don't see an unsent claim ([why](ledger/decision-an-unsent-claim-stands-in-one-table.md)).
- `standingOf` (`claims/unsent-rules.ts`) says what a claim on origin means for ours. `replaces` names whose place it may take. A push without an answer is repeated only after two minutes ([why](ledger/gotcha-a-late-push-brings-a-claim-back.md)).
- The release is asked twice: by what the hub knows before the take (`knownHold`), and on origin once the claim is there (`mayKeep`). When it came first, the claim goes and the session reads `claim-lost`.
- `claim release` always leaves a closing, or drops a claim that origin never heard of. Crews release the claims of ended sessions live, because their starts ask GitHub anyway.
- `phase_folders` gets its row when origin decided, also for whoever lost. That row stops their ticks and pushes.
- A cloud start still uses `takeOnRemote`. It and a take here exclude each other in `saveAttempt` and `takeUnsent`.

## Ports and enforcement

- **Two capabilities, told apart by type.** Since phase 7 `Git` is the local one: `run` and `out` take `LocalWords` (`core/local-verbs.ts`). `RemoteGit` has named actions, and `networkGit` takes any words. Both are asked for where the call goes out ([why](ledger/decision-git-is-the-local-one.md)).
- `localGit` in `core/local-git.ts` already sets `GIT_ALLOW_PROTOCOL=""` and refuses other programs. Since phase 2 the async runner of `localGitReaders` refuses them too.
- **A rule of our own** under `[lint] plugins` in `bunfig.toml`. A probe with Bun 1.5.0 caught `git.run(["push"])`, the same call on a variable named `g`, and `ls-remote` in `board/`. It bans remote Git verbs, `gh` and starting processes outside the adapter folders. It skips Git's own options as `gitCommand` in `core/git-process.ts` does, or it misses the fetch in `commands/origin-status.ts`.
- **Reach through helpers** is checked in `tests/one-way-out.test.ts`: a command's imports to a file that goes out, stopping at the modules that read or save in the hub ([doors](ledger/decision-doors-of-the-one-way-out.md)). Commands are listed by name.
- **Exceptions** are a list with exact counts, like `REAL_GIT_CAP` in `tests/real-git-allowlist.test.ts`. The lint rule compares each file with its own number. `one-way-out.test.ts` checks the list itself and runs in every `verify`. 171 files start a process or reach outside today, about a dozen without `Runner`.
- `lint-boundaries.test.ts` and `contributor-hooks.test.ts` copy `bunfig.toml` into a temporary project, so both have to copy the plugin too. `tsconfig.json` has to include `lint/`.
- **What stays live:** claims of cloud starts, starts, merges, releases, pushes, publication on main, new cards, the sync itself, and programs on this computer. `kind` in `lint/exceptions.json` names one of them for each file, and `one-way-out.test.ts` holds the set.
