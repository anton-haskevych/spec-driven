---
date: 2026-12-30
wave: 0
lens: implementation
slug: why-saves-and-starts-get-stuck
brief: product-brief.md
---

# Recon Wave 0 — why saves and starts get stuck

*Source of record — do not edit. Distilled into the spec by `/spec create`.*

Paths start at `skills/spec/tools/`. Lines are from 2.136.0 (`d97ee936d`). Every result comes from real Git in throwaway repositories. The scripts are in `2026-12-30-probes/`, run with `SPEC_HUB=<scratch> NODE_ENV=test bun <script> <checkout>`.

## Verified

**The mechanism.** A tool notes where it was, and later goes on only when the folder is still at exactly that commit. Agents commit all the time, so it isn't.

| Place | Where | One ordinary commit later |
|---|---|---|
| Branch save | `publish/publish.ts:70`, `publish/snapshot-checkout.ts:10,23`, guard in `publish/save-scope.ts:44` | 4 of 9 ways to fail end stuck for good (`save-matrix`) |
| Crew lane save | `publish/publish.ts:39` returns the noted result | Says "docs published" with the old commit. The new documents never arrive (`lane-save`) |
| Conflict fix | `publish/resolve-docs.ts:125`, catch-up in `publish/resolve-docs-sides.ts` | 4 of 5 stuck, also when nothing failed and the agent only committed during the fix (`conflict-fix-matrix`) |
| Queue for main | `publish/delivery.ts:57,65,72` | New commits are fine. A push that origin turns down is held for good, later saves of those documents get the same old reason, and the phase can't be given back (`sessions/closings.ts:84,97`) (`main-queue-lost-race`) |
| Worker start | `crew/required-code.ts:17`, from `crew/verify-start.ts:88` and `commands/crew/second-look.ts:41` | A worker that merged main first is refused and hands off |

A push without an answer mostly recovers (`reconcile`, `publish/save-send.ts:35`). One that certainly failed gets stuck, because only the first kind looks at origin.

**What happened.** Seven chats between Dec 24 and 30 on saves and conflict fixes. Six workers on Dec 29 and 30, all after a merge of main that the project's own start gate asks for before the claim. Each phase then needed a second worker, 3 to 11 minutes later. The refused ones wrote no code.

**The trigger on Dec 30.** The third push of a branch save was turned down. The branch's reflog shows "update by push" to that same commit in the same second, and Git writes that only for a push the server accepted. So another process on the computer had pushed it. The only other code that pushes that branch is the background sender (`sync/send-work.ts:132`, `publish/push-commit.ts:33`). It asks nothing about a save under way.

**The wrong reason shown.** GitHub words a lost race `[remote rejected] (cannot lock ref '…': is at X but expected Y)`. `LOST_RACE` in `core/remote-push.ts:44` has only local Git's words, so this is "denied", and the reason shown is the first `remote:` line, GitHub's security notice.

Every push is judged there, the board's too. It happened live while this spec was being prepared: `card add` answered
`refused, nothing written. cannot lock ref 'refs/spec-board/record': is at … but expected …`, because another session saved to
the board in the same second. With local Git's words the same command reads the board again and retries.

**How it came about.** Until 2.97 a save kept no notes. On the same 9 failures 8 recovered and the 9th asked for a conflict fix against the branch's own earlier save. #121 (Dec 20) added the notes, "never publish twice" and "never pick up a later HEAD as part of this save" (`fast-reliable-commands/technical.md`). Its own replay showed a wrong failure report, not a double publish, and none was found. The story behind "twice" was a message to a worker. #147 (Dec 23) added the background sender. #190 (Dec 28) added the exact commit to worker starts. The recovery tests never commit between two tries. `tests/save-recovery.ts:186` expects the refusal.

**Cost.** One project: 2,133 branch saves in 30 days, 943 in the last 7. Between the first and the last push arriving: median 13 s over 30 days, 15 s in the last 7, p90 27 s. One save makes 8 network calls (`ls-remote fetch ls-remote push ls-remote fetch push push`) and 155 Git calls.

**Without notes it works.** `no-notes-model`: each save is worked out from HEAD and origin. The documents become a commit on the merge base. The branch records it first, by a merge commit with HEAD's own files. Then branch and main leave in one push. 37 random runs with 88 cuts, a commit after each cut, a second author on main, background pushes, merges of main, added and deleted documents: all saved at the first normal try, no code on main, no conflict of the branch with itself. Two council seats got the same from models of their own.

**Agents can't get out today.** `close-check` names the save that refuses (`close/points.ts:27`). `references/send.md` says to use the same command and preserve the attempt. `capabilities.md` forbids another entry, and `spec.ts push`, which clears the note by accident (`publish/save.ts:57`), is one.

## Reuse

- `core/land-on-ref.ts:44` and the board's sender (`sync/send.ts:37`, `record/next-group.ts:41`) already work without notes: look, act, look again. They find a change by its mark in origin's history.
- `publish/doc-receipts.ts` keeps what landed, from which commit. That stays true.
- `tests/simulator/two-people.test.ts` cuts the board's saves at random. Document saves have nothing like it.
- `lint/one-way-out.ts` and `lint/exceptions.json` already list what may reach GitHub, so a command without a case in the new test can be found.

## What bites

- The strict check at `publish/resolve-docs.ts:125` has one real job. Without it `resolvedMerge` (`publish/resolve-docs-sides.ts`) lays main's whole files over the branch and undoes what the agent wrote meanwhile. It needs a real merge.
- `snapshotBase` (`publish/snapshot.ts`) searches commit subjects for `docs(spec): snapshot`. An unlanded one becomes the base and documents are skipped (`_ledger/gotcha-snapshot-on-branch-not-on-main-becomes-the-base.md`). With the merge base that is gone, but older versions still search. New records need another subject.
- Older versions share the hub and leave notes there. Ignore theirs.
- The merge back stays needed: with later edits to the same lines, `git merge origin/main` conflicts without it. Two readers use it too (`workspaces/edited-here.ts`, `workspaces/folders.ts`).
- A save moves HEAD. A `git commit` that runs at the same moment fails once with `cannot lock ref 'HEAD'`, exit 128, and nothing is lost. The same today.
- After a rebase or an amend the record can be gone. That costs one ordinary conflict.
- Starts and closings wait for the ids of saves. A replaced save counts as landed with the one that replaced it. It is never just deleted.

## The cut (council of five, 2026-12-30)

Linus Torvalds, a SpaceX flight engineer, Martin Kleppmann, a designer of tools for agents, and an owner who runs ten agents.

| Kept | Cut | Held back |
|---|---|---|
| Worker start stops comparing the commit. Branch and required merges stay checked | Branch saves through main's queue: a conflict would show after the agent left | Saves nobody waits for: look at the wait again after this |
| After a push was turned down, look at what origin has before believing it. One place for every push, the board's too | | |
| The queue holds only what needs somebody. A newer save replaces a held one, a lost race is tried again | Documents off the branches: right, and far too big | `crew/verify-start.ts:78`: any change to the phase between launch and claim refuses the worker. Nobody hit |
| A test that cuts every saving command at each outside call, commits, and does only what the last line says | A lock between a save and the background push: origin decides | `launch/document-starts.ts:141`: a waiting start wants the folder identical to what landed. Nobody hit |
| Branch saves, lane saves and conflict fixes keep no notes and leave in one push | Repair commands, `--force`, dashboards, nicer messages for their own sake | |
| The rules "never twice" and "never a later commit" go, with their guide text | An interim patch for saves that this replaces within days | |

The two held-back checks join the work when the new test trips over them.

## Neighbors

- `local-first-commands` (in progress): related. Its phase 7aa changes `claims/` and `sync/{send,give-back,settle-attempts}.ts`. It leaves document saves alone. Same direction: "tell, don't block".
- `fast-reliable-commands`, `fast-and-reliable-workflow`, `safe-to-close`, `oversee-one-spec`, `overseer-recovery` (finished): own the code this changes.

## Still open

- Which gates and hooks run on a push of two refs, and what the push gate must know (`plan/push-gate.ts`, `publish/push.ts`).
- How the conflict fix looks without notes: what the side folder records, and how its result reaches a branch that moved on.
- Who else reads `publications`, the snapshot subject or the merge back.
- How a cloud worker saves, whose computer is gone when it ends.
- Where the new test runs, and what it costs. `verify` aims for under ten seconds.
