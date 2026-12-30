---
date: 2026-12-30
wave: 1
lens: implementation
slug: saves-without-notes
brief: product-brief.md
---

# Recon Wave 1 — saves without notes

*Source of record — do not edit. Distilled into the spec by `/spec create`.*

Paths start at `skills/spec/tools/`. Lines are from 2.137.0 (`46d4933a6`). Four explorers read, and the main thread opened what the plan rests on and ran the probes in `2026-12-30-probes/`.

## Verified

**One function opens every document save.** `openSave` (`publish/save-attempt.ts`) has four callers: `authorSave` (`publish/save.ts:53`, for `push` and for `publish-docs` on a branch), `publishDocs` (`publish/publish.ts:33`, for lanes in `plan/lane-delivery.ts:39` and for the crew's own landing in `crew/deliver-lane.ts:57`), `namedSave` (`publish/named-save.ts:63`, the queue for main) and `pushResolution` (`publish/resolve-docs.ts:124`). All four read and write the hub table `publications`. So the table goes only when all four have moved.

**A named save from a branch is not queued.** `captureDocs` returns nothing off main (`publish/scoped-docs.ts:65`), so `publish-docs <name>` takes the three-push road there.

**The algorithm, tried on random histories** (`no-notes-hard-cases`). One save is:

1. Fetch main. Take the merge base of HEAD and main, all of them when there are several.
2. The documents changed since then become one commit X on the merge base, with HEAD's documents and nothing else.
3. Merge main with HEAD (`git merge-tree`) and take only the documents from the result. That is what goes to main, as a commit with main and X as parents. A conflict in a document stops here, and nothing was sent.
4. The branch records X by a merge commit with HEAD's own files, before anything leaves.
5. One push sends the branch and main.

Nothing is stored. Whether an earlier try arrived is read from ancestry: X is in main or it isn't. Checked after every history: the agent's documents are on main, no code went along, a teammate's text was never replaced unless the agent had it in its folder and changed it, main merges into the branch without a conflict of the branch with itself, and a second save sends nothing to main.

Result: 214 histories with 357 cuts, 57 conflict fixes and 266 merges of main, some of them outdated. All passed. An early
version of the check raised one false alarm: the agent had merged the teammate's line and then changed it on purpose. The
same history passes with a check that knows what stood in the folder. Not modelled: project hooks, push gates, two computers
on one branch.

**A conflict fix needs no way back into the branch.** In the same runs the fix went only to main, while agent and teammate kept committing. The branch holds X, so its older text counts as unchanged by us and the next save leaves the settled lines alone. Bringing the result into the folder is a convenience: try it, note nothing, never fail on it. That removes the reason for the strict check at `publish/resolve-docs.ts:125` and the overwriting in `resolvedMerge`.

**One push with two refs** (real Git). Each ref gets its own answer. When main loses the race, the branch still arrives. The project's pre-push hook runs once and sees both. When that hook fails, neither leaves.

**What may leave, per ref**

| Rule | Where | Branch | Main |
|---|---|---|---|
| Session lost its phase | `plan/push-gate.ts:28` | held | allowed by the rule. Today's save still stops for both (`publish/save.ts:55`) |
| Key or secret in a commit | `plan/push-gate.ts:29`, `sync/outgoing-commits.ts:45` | held | not asked today: the snapshot goes without a commit to check (`publish/save-send.ts:75`) |
| Shared branch closed for a release | `plan/push-gate.ts:31` | held | allowed for lanes only when the lane landed |
| Only documents on main | `publish/push.ts:126`, `checkOnlyDocs` | | held |
| Lane typed a plain `push` or `publish-docs` | `pr/load-layout.ts:18` | sent to `merge-back` | |

A branch that may not move must not stop its documents.

**The queue for main** (`publish/delivery.ts`). Every error that is not an unanswered push, a race lost twice or an unreachable main ends in `held=1`. Only some need somebody: a real conflict, a push gate, a changed destination or setting, lost pins, a file that is no ordinary document. The rest would pass on another try. A later save never replaces a held one, and overlapping rows wait behind it (`delivery.ts:27`). Unlanded rows hold up closings (`sessions/closings.ts`), take-overs (`commands/take-claim.ts:60`), crews (`crew/crew-store.ts:64`, `commands/crew/{tick-crew,crew-board,crew-launcher}.ts`) and waiting starts (`launch/document-starts.ts`). Nobody is told: the reason shows only in `context <spec>` and `close-check`.

**The judge of every push.** `reply` in `core/remote-push.ts:46`. After "denied" only claim release, lanes and the deletion of cloud branches look at origin before they believe it. Claims, the board, saves, `push`, the background commit and copies of unsaved work do not. No test feeds it GitHub's words.

**Worker start.** The commit is noted in `crew/prepare-worker.ts:49` and compared in `crew/required-code.ts:17`. Wrong branch and missing required merges are checked on their own next to it. Nothing else would notice another session's commits in the folder, and no incident asks for it. `launch.head` stays for counting a worker's own commits (`crew/worker-ports.ts:64`). `tests/assigned-claim.test.ts:30` pins the refusal with an invented commit.

**Cloud workers** never run these commands. They commit and push, and the overseer lands their documents through `crew/deliver-lane.ts`.

## Reuse

- `retryRaces` and `landOnRef` (`core/land-on-ref.ts`): look, act, look again, with a limit and a pause.
- `mergeTree` (`core/merge-tree.ts`), `commitOnto`, `entriesAt`, `withoutPaths` (`publish/commit-onto.ts`): everything steps 2 and 3 need.
- `pushTogether` (`publish/atomic-push.ts`) pushes several refs, but all or nothing, which is not wanted here.
- `waitForDestination` (`publish/destination-turn.ts`): one sender to main per computer. Stays.
- `PushWatch` (`plan/record-push.ts`): the board hears of each branch move. Stays.
- `tests/finish.git.test.ts` kills a command at every push and runs it again until done. It never commits in between.

## What bites

- `verify` never runs a `*.git.test.ts`, and CI runs `verify` and the simulator only. A guard in real Git alone would not run by itself.
- No list names every command that sends. `tests/one-way-out.test.ts` finds commands that reach GitHub through helpers, but stops at the hub's doors, and the lint rule skips `publish/` and `sync/`.
- A record that has not left counts as unpushed work: `close/gather.ts:133`, `trees/lane-facts.ts:14`. That is true, and the next save settles it.
- `trees/prune.ts:35` takes a reflog line `Merge made` for own work. Move the branch with plumbing, as today.
- Old rows in `publications` would keep `isUnfinished` true for close and for conflict fixes.
- The subject `docs(spec): snapshot` has one reader, `snapshotBase` (`publish/snapshot.ts:130`), in this version and in every older one still running.

## Implementation lock

Seams, reuse, blast radius and tests are known. Two choices are for `create`: how the guard runs by default, and in which order the four callers move.
