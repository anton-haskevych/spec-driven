# Saves and Starts Never Get Stuck: Technical

Paths start at `skills/spec/tools/`. Ground truth: [wave 0](research/2026-12-30-wave-0-why-saves-and-starts-get-stuck.md), [wave 1](research/2026-12-30-wave-1-saves-without-notes.md), [craft](research/2026-12-30-craft-saves-without-notes.md). Two working models: `research/2026-12-30-probes/no-notes-model.ts.txt` and `no-notes-hard-cases.ts.txt`.

## 1. What keeps a save from getting stuck

Everything stored stays true whatever anyone does next: the document commit, and that the branch holds it. Where a save stands is read again each time, from HEAD and origin. So nothing compares HEAD with a commit noted earlier, and no refusal depends on one.

## 2. A branch save (`publish/save.ts`, `publish/snapshot.ts`)

1. **Look.** Fetch main. Take all merge bases of HEAD and main. The documents changed between the first one and HEAD, minus those main has word for word, are what is missing.
2. **Document commit X.** The base's tree with all documents changed since then as HEAD has them, deletions included. Parents: all merge bases. Built with `commitOnto` and `entriesAt` (`publish/commit-onto.ts`).
3. **Onto main.** `mergeTree(git, main, head)` (`core/merge-tree.ts`), then main's tree with only the documents from the result. A conflict counts only in a document. The commit for main has main and X as parents and keeps the subject `docs(spec): publish <spec>`.
4. **Record.** A merge commit with HEAD's own tree and the parents HEAD and X. Move the branch with `git update-ref <branch> <new> <HEAD>`. When HEAD moved meanwhile, start over. This also happens when step 3 found a conflict, because the fix builds on X.
5. **Send.** One `git push --porcelain` with up to two refs, plain, not `--atomic`. Hooks run as today: `push` and `publish-docs` run them, lanes don't.
6. **Judge** each ref on its own (section 4). Main moved: back to step 1, with `retryRaces` (`core/land-on-ref.ts`) and its limit of 5.

Merging main with HEAD, not with X, matters when the branch merged an outdated main: then there are two merge bases, and X alone can conflict with itself.

**Subject of X:** `docs(spec): documents of <branch>`. Versions up to 2.137 search for `docs(spec): snapshot` and would take an X that isn't on main yet for their base, which skips documents silently. The new code searches for no subject. `pendingSpecDocs` keeps its name and callers (`close/gather.ts`, `publish/managed-sync.ts`) and starts from the merge base.

**One sender to main per computer** stays: `waitForDestination` (`publish/destination-turn.ts`), held from the fetch to the answer.

**On main**, `push` sends the commits themselves after bringing main up to date (`publish/sync-main.ts`), as today. There is no X.

```ts
// What a save did. Each part says only what origin has.
export type SaveResult =
  | { kind: "saved"; branch?: Pushed; docs?: Landed; stays?: string }
  | { kind: "conflict"; paths: string[] }
  // Committed here. The same command finishes it.
  | { kind: "not-yet"; reason: string; branch?: Pushed; docs?: Landed }
  | { kind: "refused"; reason: string };
```

The decision what to do after the answers is a pure rule in `publish/save-rules.ts`, in the manner of `standingOf` (`claims/unsent-rules.ts`). `publish/render.ts` turns the result into lines. New code returns results and doesn't throw text for agents.

## 3. What may leave, per ref

| Rule | Branch | Main |
|---|---|---|
| The session lost its phase (`plan/push-gate.ts`) | stays | goes |
| A key or secret in what leaves | stays | stays. Ask the gate with the commit for main, which today's save doesn't |
| Shared branch closed for a release | stays | goes. A lane's documents go only when the lane landed, as today |
| Anything but documents (`checkOnlyDocs`) | | stays |
| Origin has commits this folder lacks | stays | goes |
| Lane typed `push` or `publish-docs` | sent to `merge-back`, as today | |

A ref that stays is left out of the push. The other one goes. `PushWatch` (`plan/record-push.ts`) still hears of each move of the branch.

## 4. Judging a push (`core/remote-push.ts`)

A "no" and a missing answer are checked against origin before anybody believes them:

- Origin's ref holds our commit: **arrived**.
- It isn't where we expected it: **somebody was faster**, whatever words GitHub used.
- It is where we expected it: **a real no**, with the words of its own row. `remote:` lines count only for a declined hook, so GitHub's security notice is never a reason.
- Origin can't be read: **unknown**.

It sits behind `leasePush` and `pushOutcome`, so claims, the board, lanes and the background push get it without a change of their own. `reply` stays the pure reader of one answer. One more `ls-remote` per "no", none when all went well.

## 5. The queue for main (`publish/delivery.ts`, `named-save.ts`, `doc-queue.ts`)

- **Landed** is read from main: the pinned proposal (`publish/doc-pins.ts`) is in its history. Check that before each new try.
- **Tried again:** a lost race, a busy or unreadable Git or hub, an unreachable origin, a server error. The back-off in `commands/document-main.ts` stays.
- **Waits for somebody:** a conflict, a push gate, a changed destination or setting, a file that is no ordinary document, lost pins.
- **Taken over:** a newer save of the same spec covers the paths of a waiting or held one whose source it contains. The older row gets `replaced_by`, keeps `held = 1` so that older versions leave it alone, and lands with the newer one. Closings, waiting starts, take-overs and crews wait for ids, so a row is never deleted.
- **Told:** a row that starts to wait for somebody writes one event of the new kind `save-held` to its session (`hub/event-kinds.ts`). Older sessions skip kinds they don't know.

Data: one column, `document_saves.replaced_by TEXT`, added like the others in `hub/schema.ts`.

## 6. Conflict fixes (`publish/resolve-docs*.ts`)

- The side folder keeps its place and name. It starts at main's tip and merges X in. The merge commit's parents say which main and which X are being settled, before the commit `HEAD` and `MERGE_HEAD` do. The stored round, its owner, source and count go.
- **Send.** The settled documents on top of X become X'. The commit for main has the settled tree and the parents main and X'. When main moved, merge it in. A new conflict is a new round in the same folder, as often as it takes.
- **Back into the agent's folder:** merge X' with HEAD (`mergeTree`). Clean, and no unsaved edits in those files: `git merge --ff-only`. Otherwise leave the folder and say so. The next save is right either way, because the folder's older text equals X and so counts as unchanged.
- **On main** the waiting row says which documents. It lands with the result, as today.
- What stays: only documents may change, no conflict markers, no uncommitted edits in the side folder.

## 7. Worker start (`crew/required-code.ts`)

`checkoutProblem` checks the branch and the required merges. The parameter `expected` goes, with `head` in `crew/verify-start.ts` and `original` in `commands/crew/second-look.ts`. `launch.head` stays for counting a worker's own commits (`crew/worker-ports.ts`).

## 8. The guard

`tests/interrupted-saves.git.test.ts`, real Git:

- **Table.** Every command that saves documents × every outside call × (never arrives, arrives without an answer, turned down in GitHub's words). Then one ordinary commit. Then an agent that does only what the last line says, at most three times. It passes when the commit is still there, origin has the newest documents or a named conflict, and each printed line is true.
- **Random histories**, as in the model: commits, a teammate on main, merges of main with and without a fetch, the background push, conflict fixes while the agent works on, a slow and a failing project hook, a second computer on the branch. A fixed seed and few runs by hand, a random seed and 30 seconds in CI (`.github/workflows/plugin-metadata.yml`).
- **New commands.** A unit test walks the imports as `tests/one-way-out.test.ts` does. A command that reaches the sending function without a row in the table fails `verify`.

`tests/cutting-runner.ts` numbers the outside calls of a `Runner` and cuts the n-th. The list of real Git tests is full, so `REAL_GIT_CAP` goes to 70 with the reason.

`lint/one-way-out.ts` skips `publish/` and `sync/` today. From phase 8 on, `lint/exceptions.json` names each file there that may push, with its reason.

## 9. Older versions on the same Mac

They keep using the table `publications`, so it stays in the schema. New code neither reads nor writes it. If an old and a new version save the same branch at once, one of them loses the race and goes again.
