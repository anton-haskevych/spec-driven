# Phase 7 preflight — the board reads from the hub

Paths start at `skills/spec/tools/`. Under review: the phase entry, `technical.md` §1, §3, §9, §10 and the recon beside this file.

## The plan

One sentence: a command brings the hub up to date with at most one round, then every reader takes the record, claims, main, PRs, folder facts and main's documents from the hub and touches no network.

1. **Who asks the remote.** `board/load.ts` calls `current()` before it reads, because a tick loads the board again minutes later. Plan commands get the same call once from `dispatch.ts`, because `readPlansAt` is synchronous and lazy in about 18 of them. Flows that decide a release or publish keep their live reads.
2. **Record.** `record/shared-record.ts` gives a `RecordRead` from `documents`. `live` means that the last round had no problem and is under a minute old. Without a usable hub (Codex sandbox, no round yet) it reads what this clone last fetched, as `--local` does today.
3. **Unsent.** `record/visible-documents.ts` replaces `overlay.ts`. A change with a push attempt shows unless one of its commits is already in the confirmed tip.
4. **Claims.** The hub keeps the claim commit's text, so both board loaders decode one listing with the decoder they already have.
5. **Pull requests.** The round asks GitHub once for all open PRs with CI and the 100 ended ones changed last. `pulls` keeps that answer. After the round, whoever ran it writes changed PR documents and merge proofs to the record (`syncPrDocs` moves out of the board read).
6. **Main's documents.** Table `main_documents`, moved from tip to tip with `git diff`. A `CommittedDocs` replaces the folder `baseProject` hands out. A spec from a commit has a `path` and a `read`, never a `dir`.
7. **Folder facts.** Table `folders`: head, merge base with main, specs changed in commits, specs changed in files, edited files, commits on no remote. A moved head or merge base refreshes the committed half. The file half is refreshed when a session in that folder was active since, or for the two folders checked longest ago.
8. **Shown to people:** the age of the remote part in the header, and the reason a main folder stays behind.
9. **Deleted:** `mainline/base-cache.ts`, the writing half of `exact-docs.ts`, `record/mirror.ts`, `record/overlay.ts`, `board/pr-record.ts`'s write, `board/local-work.ts`, `fetchPrLists` in the board, `sampled`'s comparison in `crew/wait-shared.ts`, and the two folders themselves on disk.

## Findings that change the plan

1. **A round is not a second.** GitHub's answer takes 1.4 to 2.0 s in CRM and the round asks one thing after another (`sync/round.ts:51`). Both halves have to run side by side, and a command may only wait for PRs when they are older than two minutes. Waiting crews keep them at 30 s.
2. **The round's own Git costs as much as its network call.** `newest` runs one `git log` per branch (`sync/fetch.ts:112`), 20 in CRM. Only tips that differ from the stored ones need it.
3. **Another clone can run the round.** Then the hub's main tip is a commit this clone doesn't have (`sync/keep-current.ts:117`). The board needs it for merge bases and documents, so the loader fetches that one commit when it is missing, as `isBehind` does (`sync/main-folder.ts:69`).
4. **CI can be cut off.** One GraphQL page holds 100 checks. A shortened list could read as green. More than 100 counts as one unfinished check.
5. **A first read must not write 115 events.** `pullNews` says something about every PR it sees for the first time (`pr/pull-event-rules.ts:21`). The first load is a snapshot, like the board's.
6. **Writing to the record can take longer than the round's lease** (45 s, `sync/keep-current.ts:20`). So PR documents are written after the lease is given back, as the main folder step is.
7. **An attempted change can't just be planned again.** Adding a task twice shows it twice. Whether the attempt landed is a question about ancestry, so the caller passes that answer in (`record/replay.ts:69` does the same for sending).
8. **`CREATE TABLE IF NOT EXISTS` adds no column** (`hub/schema.ts:93`). The hub on this machine already has `pulls` and `claims` from trial runs. Missing columns are added when the schema number grows.
9. **`ahead-behind` counts 230 branches to learn about 20 folders.** The merge base says the same for one folder: equal to the head means merged, none means unrelated. It also says when the committed half is still right although main moved.
10. **`status` runs twice per folder**, once for spec documents and once for everything. One run answers both, when a new folder below a spec root is looked into.
11. **"Older than a minute" for every folder is exactly the check of all folders the phase forbids.** What a session did is what matters: Claude's session files say when each was last active (`sessions/live.ts:26`).
12. **`owedMerges` needs every spec's state** (`plan/merge-proof.ts:74`). In the round only the record is at hand. Joined plans say which specs they wait for, and a PR that was just merged is always checked. Specs still in files that wait for a joined spec no longer trigger a proof. The board still names it.

## Canon

- **Dependency rule.** `hub/` stays free of Git. The document and folder stores get plain rows, Git sits in `mainline/` and `workspaces/`. `sync/` doesn't import the board.
- **One place per fact.** `pulls` keeps GitHub's answer in the shape `toPrRows` maps, so there is one mapper. Claims keep their text, so there is one decoder.
- **Illegal states.** `SpecFolder | CommittedSpec` makes a stray `join(spec.dir, …)` on main's documents a type error. That was the reason an earlier spec chose a real folder.
- **Command and query.** A board read writes nothing to the remote any more.
- **Guards.** `tests/runtime-boundaries.test.ts` sees indirect imports for `sync/` and `hub/`. No guard says that a board read makes no network call. The first test does.

## Defaults applied

- 15 s for commands, as `technical.md` §3 says. PRs two minutes for commands, 30 s for whoever waits.
- `--json` of `board` keeps its shape and gains `base.readAt`.
- `record status` names the hub's reading time in place of the folder's age.
- The folders `spec-board/base` and `spec-board/record` are removed the first time main's documents are stored.

## Forks for you

None.
