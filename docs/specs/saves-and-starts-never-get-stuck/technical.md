# Saves and Starts Never Get Stuck: Technical

Paths start at `skills/spec/tools/`. Ground truth: [wave 0](research/2026-12-30-wave-0-why-saves-and-starts-get-stuck.md), [wave 1](research/2026-12-30-wave-1-saves-without-notes.md), [craft](research/2026-12-30-craft-saves-without-notes.md). Two working models: `research/2026-12-30-probes/no-notes-model.ts.txt` and `no-notes-hard-cases.ts.txt`. `code-through-saves.ts.txt` and `doc-put-back.ts.txt` show two mistakes of the first design and that this one doesn't make them.

## 1. What keeps a save from getting stuck

Everything stored stays true whatever anyone does next: the document commit, and that the branch holds it. Where a save stands is read again each time, from HEAD and origin. So nothing compares HEAD with a commit noted earlier, and no refusal depends on one.

The queue for main still stores what was asked for (`document_saves`) and what landed (`doc_receipts`). Both stay true. What goes is the position of a save in `publications`.

## 2. A branch save (`publish/save.ts`, `publish/snapshot.ts`)

**What each command sends.** The refs are an input of the save, not something it finds out.

| Command | `docs: main`, on a branch | `docs: branch` | On main |
|---|---|---|---|
| `push` | the branch, no documents to main | the branch | main's own commits, after `syncMain` |
| `publish-docs [<spec>]` | the branch and the documents | refused, as today | without a name like `push`, with one the queue (section 5) |
| `merge-back <spec> --push` | the lane onto the shared branch, then the documents | the lane | |

`push` and `publish-docs` run the project's hooks, lanes don't. All as today.

1. **Look.** Fetch main and this branch in one call. Merge main and HEAD with `mergeTree` (`core/merge-tree.ts`). **What is missing on main are the documents that this merge would change there**, and those in conflict. Nothing missing: no X, only the branch.
2. **Document commit X.** The merge base's tree, the first one when there are several, with all documents changed since then as HEAD has them, deletions included. **One parent: that base.** An X with the same tree and parent that HEAD already contains is used again, so a retry adds no commits.
3. **Onto main.** Main's tree with only the missing documents from the merge in step 1. A conflict counts only in a document. The commit for main has main and X as parents and keeps the subject `docs(spec): publish <spec>`.
4. **Record.** A merge commit with HEAD's own tree and the parents HEAD and X. Move the branch with `git update-ref -m … <branch> <new> <HEAD>`, as `publish/sync-main.ts` does. No file changes, so it needs no `fastForward`. When HEAD moved meanwhile, start over. This also happens when step 3 found a conflict, because the fix builds on X.
5. **Send.** One `git push --porcelain` with the refs that may leave, plain, not `--atomic`. **A document conflict takes only main out.** The branch leaves all the same, with its code, as today.
6. **Judge** each ref on its own (section 4). Main moved: back to step 1, with `retryRaces` (`core/land-on-ref.ts`) and its limit of 5, and only with what hasn't arrived. The branch moved on origin: it stays, with the line that says to merge it.

**Why one parent.** A commit says that it contains everything its parents have. With all merge bases as parents and the tree of the first, X says it has main's newer code while its files don't. X then becomes the next merge base, and a later merge of main, or of the PR, takes code back without a conflict. Tried on 18 cases with an outdated main merged between two saves: 11 wrong, 8 of them silently. With one parent none, and no document conflicts more often (`code-through-saves`).

**Why the merge says what is missing.** Compared with one merge base, a document that was put back to that base's text looks unchanged, and main keeps the other text for good (`doc-put-back`: 2 of 4 lost, with the merge none). It also doesn't name documents that only a teammate went on with.

Merging main with HEAD, not with X, matters when the branch merged an outdated main: X alone can then conflict with itself.

**Subject of X:** `docs(spec): documents of <branch>`. Versions up to 2.137 search for `docs(spec): snapshot` and would take an X that isn't on main yet for their base, which skips documents silently. The new code searches for no subject. `pendingSpecDocs` keeps its name and callers (`close/gather.ts`, `publish/managed-sync.ts`) and answers with the rule of step 1, so `close-check` and the save never disagree.

**Two functions.** `prepareSave` does steps 1, 2 and 4. `sendSave` does 3, 5 and 6 with the refs it is given, and prepares again after a lost race. X is used again then, so a branch that has landed doesn't move. `authorSave` calls one after the other. A lane lands on the shared branch in between and then sends documents only. A conflict fix prepares with what was settled. `push` on main only sends.

**What `openSave` did, and who does it now**

| Duty | From now on |
|---|---|
| One sender to main per computer (`waitForDestination`) | `sendSave`, with `awaitDestination`, for a push of documents alone. One that carries the branch goes without: a project hook can run for minutes on its code, and everybody else would wait. When main moved meanwhile, the next push has only documents |
| Nobody else changes the main folder during an unnamed save on main (`waitForMainFolder`) | The save on main, around `syncMain` and its push |
| `origin` still leads where it did (`checkDestination`, `turn.check`) | The save, right before the push |
| One save per branch at a time | Git: `update-ref` with the old value, and origin |
| A queued save counts as landed | The queue (section 5) |
| Setting the upstream (`trackBranch`) | The save, when the branch arrived |
| Progress and "unfinished" | Nobody |

**Leftovers of older versions.** A save that 2.137 left unfinished keeps its row in `publications`, and an older version can add one any time. Conflict fixes and lanes still read that table until phases 6 and 7. So from phase 5 on (phase 3 for main) they count only a row of a conflict fix whose side folder exists in this session, and go on over every other one. Two such rows were in the hub on the day of the review.

"This tree with these documents from that commit" is one plain helper in `publish/commit-onto.ts`, from `entriesAt` and `withoutPaths`. It keeps file modes, because specs hold executable files. The save, the queue and the conflict fix build main's commit with it. `checkedEntries` (ordinary documents only) stays in `scoped-docs.ts` for the queue. Moved along, it would close an import cycle and refuse those files.

```ts
// What became of one ref. Each says only what origin has.
export type RefFate<T> =
  | { kind: "arrived"; value: T }
  | { kind: "nothing" }                      // had nothing to send
  | { kind: "stays"; reason: string }        // a rule of ours (section 3)
  | { kind: "conflict"; paths: string[] }    // documents only
  | { kind: "not-yet"; reason: string }      // the same command finishes it
  | { kind: "turned-down"; reason: string }; // origin or a project hook said no

// `next`: the command that goes on, in full.
export interface SaveResult { branch: RefFate<Pushed>; docs: RefFate<Landed>; next?: string[] }
```

**Decisions apart from Git.** `publish/save-rules.ts` is pure, in the manner of `standingOf` (`claims/unsent-rules.ts`), and has two rules: which refs may leave (section 3), and what the answers mean: done, from the top, or stop. `save-rules.test.ts` has a case per row and runs in `verify`, which never runs real Git. `publish/render.ts` turns the pair into lines. New code returns results and doesn't throw text for agents. "turned-down" and not "refused", because `PushOutcome` says "refused" for a lost race.

## 3. What may leave, per ref

| Rule | Branch | Main |
|---|---|---|
| The session lost its phase (`plan/push-gate.ts`) | stays | goes |
| A key or secret in what leaves | stays | stays. Asked once for both, about HEAD before the record. X holds nothing else, and a person's `--cleared <commit>` names the agent's commit. An X that HEAD has already goes along as cleared |
| The gate couldn't look (`unread`, or a key check that failed) | not yet | not yet |
| Shared branch closed for a release | stays | goes. A lane's documents go only when the lane landed, as today |
| Anything but documents (`checkOnlyDocs`) | | stays |
| Origin has commits this folder lacks | stays | goes |
| Lane typed `push` or `publish-docs` | sent to `merge-back`, as today | |

A ref that stays is left out of the push. The other one goes. That a session which lost its phase still sends its documents is new for `push` and `publish-docs`: `PushHold.lost` says "documents included" today, and `authorSave` stops for both. `PushWatch` (`plan/record-push.ts`) still hears of each move of the branch.

## 4. Judging a push (`core/remote-push.ts`)

`reply` and `pushOutcome` only read an answer. They have no Git and stay pure. Beside them comes one function that pushes and then finds out what became of it. It gets the ref, what origin had there (`expected`, if the caller knows), what should be there (`wanted`: a commit, or nothing for a deletion) and the destination. It answers with a `PushOutcome`, as today, so no caller needs an adapter. What it finds is decided by a pure `fateOf(reply, seen, wanted, expected)`:

| Git's answer | Origin has what we wanted | Origin is unchanged | Origin has something else | Origin can't be read |
|---|---|---|---|---|
| Yes | arrived, without a look | | | |
| No, by a hook or a rule, or it never left | arrived | **a real no** | **a real no** | a real no |
| Any other no | arrived | **a real no**, with the words of its own row | somebody was faster, whatever words GitHub used | unknown |
| None | arrived | **unknown**, it can still arrive | somebody was faster | unknown |

- **"Has what we wanted"** means that the tip is our commit or was built on it. When the tip is another commit, fetch it and ask for ancestry. For a deletion it means that the ref is gone.
- **By a hook or a rule:** the row says `hook declined`, or nothing left at all (`reply` knows that case: exit 1 and no rows). Main often moves while a hook runs its tests. Taken for a lost race, the failing hook would run five times and nobody would see its reason.
- **"Unchanged" without `expected`** (a plain push): origin's tip is part of our commit, or the ref isn't there. Git would have taken that push, so the no is real.
- The look uses `remoteGit(git).listRefs` and `fetch`. `listRefs` gets the `destination` that `push` has, because the board pushes to a pinned address.
- **No answer and nothing changed stays unknown.** Claims wait two minutes for such a push (`canStillArrive`). Called a no, a late one could bring back a claim that was given back.
- **The board's `=`** ("up to date") stays "somebody was faster" without a look (`record/ref.ts`), because two writers can make the same commit.
- `remote:` lines are the reason only for a declined hook, so GitHub's security notice never is.
- One more `ls-remote` per "no" or missing answer, none when all went well.

**Who uses it.** Moved: `leasePush` (claims, lanes, cloud branches, a new shared branch), `record/ref.ts`, `core/land-on-main.ts`, `publish/push.ts`, `publish/push-commit.ts`, `sync/saved-edits.ts`, and the save from phase 5 on. Their own second looks go: `confirmed` in `merge-back.ts`, the end of `pushOver`, `deleteCloudBranch`, the one in `land-on-main.ts`. Not moved: `publish/atomic-push.ts`, which judges its refs together, `publish/held-commits.ts`, whose refs are named after their commit so that a repeat is harmless, and `publish/save-send.ts`, which phase 8 deletes. Its helpers with other users need a home before that: `containsCommit` (`merge-back.ts`, `doc-proposal.ts`) and `advertised` (`revision.ts`).

## 5. The queue for main (`publish/delivery.ts`, `named-save.ts`, `doc-queue.ts`)

- **Landed** is read from main: a pinned proposal (`publish/doc-pins.ts`) is in its history. Check that before each new try. Each try pins its proposal beside the earlier ones until the save lands, because one without an answer can arrive after the next was made. A save with nothing left to send lands at the main it was compared with.
- **One change in the hub lands a save.** Checked against the sender's lease, it sets `landed`, writes the receipts and lands the rows this one replaced. `creditDocuments` does the first two today, called from `publications.ts`. It is run again at the start of each delivery, for a sender that died in between and for an older version, which lands only the newer row. The receipts stay: they tell the next save which text main already took (`documentDelta`).
- **What a failure means** is a pure rule in `publish/queue-rules.ts`: a closed list of kinds, and a `switch` without a `default` that says "try again" or "waits for somebody". `named-save.ts` returns the kind, and the row keeps it. Nothing reads error text.
  - Try again: a lost race, a busy or unreadable Git or hub, an unreachable origin, a server error. The back-off in `commands/document-main.ts` stays.
  - Waits for somebody: a conflict, a push gate that said no (one that couldn't look: try again), a changed destination or setting, a file that is no ordinary document, lost pins.
- **Taken over.** A queued save is only the difference to the one before it (`afterQueued`): files that didn't change since are left out, and the others are compared with the older save's text. So a newer row can't simply land in place of an older one. The sender works the difference out again, under its lease and after it checked that the older one hasn't landed: `documentDelta`, as for every new save, from the newer source, over the folder and `--also` files of both. Only when the newer source contains the older one.
  - The new inputs get pins of a fresh name. One change in the hub switches the row to them, then the old pins go. A crash in between leaves either state whole.
  - After an amend or a rebase the two are from different histories. Today the newer save can't even be queued then (`afterQueued`). From now on it is queued with its own full difference and doesn't wait behind a held older one.
- The older row gets `replaced_by`, keeps `held = 1` so that older versions leave it alone, and lands with the newer one. Closings, waiting starts, take-overs and crews wait for ids, so a row is never deleted.
- **One function says how a row stands**: waiting, needs somebody, replaced, landed. `held` alone now means two things, so nothing else reads it. Readers today: `documentNotice`, `queueDocuments`, `wakeDocuments`, `pendingHere` in `close/gather.ts`, `localReviewMatches`, and the overlap check in `delivery.ts`. `pendingFor` returns the standing instead of `held`, so a forgotten reader doesn't compile. `heldConflict` takes the oldest conflict today and has to skip replaced rows.
- **Held before this version.** Such a row has `held = 1` and no kind. It gets one new try, and what comes of it is stored and told. The same for a row that an older version still running holds.
- **Told:** a row that starts to wait for somebody writes one event of the kind `saved-edits` ("what a session hears about its own unsaved work") to its session, in the same change. No new kind, so older sessions hear it too. When the session has closed, whoever works in the project next hears it, as with dropped changes (`droppedOfClosed`). `finish` doesn't wait for the queue, so that is the usual case.

Data: two columns, `document_saves.replaced_by TEXT` and `document_saves.failure TEXT` (the kind), added like the others in `hub/schema.ts`. `failure` also says which save is in conflict. `doc_conflicts` says it today and goes out of use here and, for fixes without a queued save, in phase 7. The table stays for older versions.

## 6. Conflict fixes (`publish/resolve-docs*.ts`)

- The side folder keeps its place and name. It starts at main's tip and merges X in. The merge commit's parents say which main and which X are being settled, before the commit `HEAD` and `MERGE_HEAD` do. The stored round, its owner, source and count go. What they told is read elsewhere:
  - **Whose:** the branch that is checked out contains X, or the queue has the save. Otherwise the fix belongs to another branch, and the command names it.
  - **Landed:** X' (below) is committed on the side branch before the push. In main's history means landed.
  - **Age**, for the clean-up of folders whose session died (`reapStaleTrees`): the last change in the folder's own Git directory. Its `unpublished` check stays.
  - On main the folder starts at the commit that `sides` builds, not at main's tip, as today.
  - A folder begun by an older version still has its file. Read `docs` and `tip` from it. Nothing writes it any more.
- **Send.** The settled documents on top of X become X'. The commit for main has the settled tree and the parents main and X'. When main moved, merge it in. A new conflict is a new round in the same folder, as often as it takes.
- **Back into the agent's folder:** merge X' with HEAD (`mergeTree`), make the commit, and move the folder with `fastForward` (`core/fast-forward.ts`). It arrives or changes nothing, and names the files in the way. A bare `git merge --ff-only` obeys `merge.autostash`, which can leave conflict markers and still succeed. A conflict or files in the way: leave the folder and say which of the two it was. Unsaved edits only: the next save is right anyway, because the folder's older text equals X and so counts as unchanged. New commits in the same lines: the next save asks to settle those.
- **On main** the waiting row says which documents. It lands with the result, as today.
- What stays: only documents may change, no conflict markers, no uncommitted edits in the side folder.

## 7. Worker start (`crew/required-code.ts`)

`checkoutProblem` checks the branch and the required merges. The parameter `expected` goes, with `head` in `crew/verify-start.ts`. In `commands/crew/second-look.ts` `original` also decides **whether** the folder is looked at. Its condition becomes `worker.claimedAt === undefined || producers.some(p => p.merges)`. Without that, a new worker with no required merge would lose its branch check. `launch.head` stays for counting a worker's own commits (`crew/worker-ports.ts`).

## 8. The guard

`tests/interrupted-saves.git.test.ts`, real Git:

- **Table**, in a file of its own (`tests/interrupted-saves-table.ts`), so that the unit test below can read it. Every entry that saves documents × every outside call × (never arrives, arrives without an answer, turned down in GitHub's words, the process dies there). A cut is named by its call, for example "push of main", because phase 5 changes how many there are. Cuts of a push get all four, other calls only "never arrives" and "dies". Then one ordinary commit. Then an agent that does only what the last line says, at most three times.
- **The agent needs no parser of its own.** A result that asks for something carries the command as data (`next`). The renderer prints it, the agent runs it, and the test checks that the last line contains it.
- **It passes when** the commit is still there, origin has the newest documents or a named conflict, and each printed line is true. Each kind of line has a check against origin. A line that has none fails.
- **What gets stuck today** stands in the table with its exact end, for example "refused: checkout changed". The case checks that end and not just that something fails, or a broken harness would look right. Whoever repairs a row changes it.
- **Rows that start in the middle:** a note that 2.137 left in `publications`, then a document conflict. A queued save held by 2.137.
- **Random histories**, as in the model: commits, a teammate on main, merges of main with and without a fetch, the background push, conflict fixes while the agent works on, a slow and a failing project hook, a second computer on the branch, a commit during a save. **Agent and teammate also change, change again and revert code.** **So with documents.** A second history without saves runs beside it, and code has to merge the same in both. It runs through `holdsInEveryOrder` (`tests/simulator/random-orders.ts`), which has the fixed seed, `SIM_SEED` for CI and the shortest failing steps. Few runs by hand, about 30 seconds of them in CI (`.github/workflows/plugin-metadata.yml`). The table has its own time, also 30 seconds.
- **New commands.** A unit test walks the imports as `tests/one-way-out.test.ts` does. An entry that reaches the sending function without a row fails `verify`. That is `send` in `publish/save-send.ts` in phase 4 and `sendSave` from phase 5 on. `crew/deliver-lane.ts` counts as one entry and the walk stops there, or every crew command would need a row. Entries are the commands that send, `finish` and `deliver-lane` included, and `commands/document-main.ts`, which `publish-docs` on main starts as a process of its own, so that no import leads there.

`tests/cutting-runner.ts` names the outside calls of a `Runner` and cuts the chosen one. The list of real Git tests is full, so `REAL_GIT_CAP` goes to 70 with the reason.

`lint/one-way-out.ts` skips `publish/` and `sync/` today, and knows only "remote", so a fetch and a push look alike. Phase 8 adds a way of its own for pushes, which counts there too. `lint/exceptions.json` names each file that may push, with its reason: one judge, named senders. `tests/one-way-out.test.ts` refuses exceptions for these folders and changes with it.

## 9. Older versions on the same Mac

They keep using the table `publications`, so it stays in the schema. New code neither reads nor writes it. If an old and a new version save the same branch at once, one of them loses the race and goes again.

## 10. Neighbor

`setup-and-check-workers` plans `publishDocsThenPush` around `publishDocs` and reads `pendingSpecDocs`. The second keeps its result. The first goes in phase 6 here. If that helper is on main by then, phase 6 moves it too: the new save sends documents and branch in one push, so the helper is that save with both refs. If it isn't, that spec builds on the new save.
