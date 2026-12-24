# Code Map — Fast, Reliable Spec Operations

Load-bearing files this spec depends on or introduces. Paths start at `skills/spec/tools/`.

## Introduced by this spec

| File | Role | Phase |
|------|------|-------|
| `runtime/worker-host.ts` | The one interface to workers, with one adapter per host beside it | 2 |
| `runtime/claude/snapshot.ts` | Which process belongs to which Claude job, as a pure function over the files | 2 |
| `runtime/gated-send.ts` | Runs the caller's last check and the send in one step, for starts and messages | 2 |
| `crew/start-request.ts`, `known-worker.ts` | What a worker gets, and what its host needs to recognize it | 2 |
| `commands/crew/message-worker.ts`, `crew/actions/message.ts` | How a message reaches a worker, and finding one whose reply got lost | 2 |
| `core/from-source.ts`, `off-limits.ts` | Whether the tools run from a source checkout, and what they then keep off. The first is all `hub/files.ts` may know. `core/run.ts`, `withCrews`, `ghWrites`, the sweep and `startSender` ask the second | 12aa |
| `core/fast-forward.ts` | The one way to move the branch that is open in a folder | 2a |
| `trees/open-sessions.ts` | Who is open on this computer in both apps, for placing and pruning | 12 |
| `trees/freshness.ts` | How a folder stands against its published branch, and the words for it | 2a |
| `context/pick-up.ts`, `last-work.ts`, `branch-documents.ts` | Who worked on a phase last, and the newest documents. Phase 7 changes where the facts come from | 2a |
| `crew/sent-worker.ts` | Whether a crew worker still needs a folder as it was at launch | 2a |
| `hub/open.ts`, `schema.ts`, `change.ts`, `events.ts`, `wait.ts`, `project-id.ts` | The SQLite file and the only ways to read and write it | 3 |
| `hub/files.ts`, `problems.ts` | Which file is the hub, and what each SQLite error means for a person | 3 |
| `hub/event-kinds.ts` | Every kind of event, typed | 3 |
| `hub/replace.ts` | Replaces a damaged hub | 3 |
| `crew/rules/crews.ts` | The rows of crews, workers and the queue, and what two workers may never share | 4 |
| `crew/rules/slots.ts`, `slot-queue.ts`, `worker-life.ts`, `takeover.ts`, `held-by-questions.ts`, `worker-need.ts` | Crew decisions as plain functions | 4 |
| `core/run-action.ts` | Carries out decisions, continues after a crash | 4 |
| `crew/actions/launch.ts`, `message.ts`, `close.ts`, `claims/release.ts` | What each action does | 4 |
| `crew/actions/look-after.ts`, `worker-row.ts` | What anybody may do about a worker they find, and `CrewStore`, which phase 5 puts in the hub | 4 |
| `tests/simulator/` | Random orders against rules, actions and tables | 4 |
| `tests/simulator/two-people.ts`, `persons-computer.ts`, `shared-origin.ts` | Two people with the real sender and claims. `told-about-claims.ts` keeps what each one heard, `two-people-checks.ts` what must hold | 8 |
| `tests/simulator/listening-sessions.ts`, `told-the-news.ts`, `what-concerns.ts`, `news-lines.ts` | Sessions that hear news: their world, what they know, what they have to know by origin, how a line reads | 9 |
| `tests/send-here.ts`, `after-round.ts` | A look before a command and the send after it, for tests that call commands themselves | 7, 8 |
| `crew/actions/tick.ts` | What a crew does each time it looks. The simulator plays it too | 5 |
| `crew/worker-ports.ts`, `worker-liveness.ts` | What hosts, folders and the board say about a worker, and whether it runs | 5 |
| `crew/launch-ports.ts`, `prepare-worker.ts` | A new worker's folder and first message | 5 |
| `crew/project-crews.ts` | Opens the crews for one command, with the claims of every clone. `notMoved` says why this clone has no rows yet | 5, 5b |
| `crew/at-work.ts`, `holds.ts`, `closed-work.ts` | Who holds a phase, what dependents wait for, and what ended workers say about trying again | 5 |
| `commands/crew/start-check.ts` | Whether one phase may start now, from values | 5 |
| `commands/crew/tick-crew.ts`, `crew-board.ts` | The tick on rows: its report, and what the board says to one crew | 5 |
| `commands/crew/launch-worker.ts`, `message-worker.ts` | One worker the overseer names, or writes to | 5 |
| `commands/crew/crew-workers.ts`, `asking-crew.ts`, `second-look.ts` | What every command on rows needs: all ports, the crew's terms, the check in the folder | 5 |
| `crew/settle-ended.ts`, `ended-work.ts`, `rules/heard.ts` | Claims and sessions of who ended, the line about it, and what the overseer heard | 5 |
| `commands/crew/start-crew.ts` | Start, takeover, pause, resume and hand-off on rows | 5 |
| `crew/crew-store.ts` | Runs, workers and the queue in the hub. Saves only what changed | 5 |
| `claims/phase-places.ts`, `commands/crew/phase-places.ts` | The place a session or a tab has beside its claim: the port and the hub's answer. Also moves it on a person's word | 5, 12a |
| `plan/push-gate.ts` | Asked before every push: whether the session still has its phase, and whether the branch is closed | 12a |
| `crew/wait-pr.ts` | Which PRs a crew waits for, for its last look and its wait | 12a |
| `tests/crew-choices.ts`, `crew-in-hub.ts`, `release-crew.ts` | What a crew would start, a crew on rows, and one that ships on real Git | 5 |
| `crew/claimant.ts` | The session behind a claim as a worker | 5 |
| `crew/crew-facts.ts`, `last-look.ts`, `watch-crew.ts` | One crew as its rows describe it, what its last look saw, and the comparison with now | 5 |
| `crew/rules/standstill.ts`, `commands/crew/standstill-line.ts` | Whether a crew stands still, and what its overseer reads then | 9a |
| `commands/crew/wait-crew.ts`, `crew/coordinator-turn.ts` | The overseer's wait on rows, and whether a coordinator has its turn | 5 |
| `crew/coordinate-crews.ts`, `commands/crew/background-ticks.ts` | The coordinator's loop, and its process: who starts it, its ports and one tick of a crew | 5 |
| `commands/crew/show-crew.ts`, `check-worker.ts`, `direct-crew.ts`, `ship-crew.ts`, `preview-crew.ts`, `crew-questions.ts` | What an overseer calls beside tick, launch, message and wait, on rows | 5 |
| `commands/crew/arriving-worker.ts` | How every command of a session gets the crews (`dispatchForSession`): place given back, lost start looked up, row entered, assignment handed on, end proof saved | 5, 12 |
| `commands/crew/tick-world.ts` | The board and GitHub as one tick reads them | 5 |
| `crew/claim-evidence.ts` | Whether the sessions behind claims still run, for whoever only looks | 5 |
| `commands/crew/open-crews.ts` | Opens the crews for one command and moves the old files first, unless it only looks. `reachOf` in `arriving-worker.ts` says which | 5, 5b |
| `commands/crew/crew-commands.ts`, `launch-request.ts` | The new `crew` command, and which worker an overseer asks for | 5 |
| `crew/assignment.ts`, `context/worker-startup.ts` | What a crew's worker was sent to do, as its first commands need it | 5 |
| `crew/run-notes.ts` | What a crew remembers from tick to tick, and its questions | 5 |
| `old-files/` | The second move: claims, unsent changes and publishing files of versions up to 2.101, and the lock those stop at. Goes with `crew/move/` | 8 |
| `old-files/landed.ts`, `ask-remote.ts` | Whether an old change landed already, proven by the board's commits, and the question to the remote before anything is compared | 8a |
| `sessions/dropped-changes.ts`, `record/change-words.ts` | Who hears that a saved change was not kept, and what a change was in words | 8a |
| `runtime/write-guard.ts` | What stops a changing command. Took the place of the writer lease | 8 |
| `workspaces/process-owner.ts`, `owner-record.ts` | Whether the process that left something is gone, and the record beside a file that has to end with its process | 8 |
| `crew/move/` | `old-*` read the old files, `settle.ts` decides who keeps a place and which crew goes on, `move-*` are the steps, `older-workers.ts` and `news.ts` are its words. A later release deletes it, together with `spec-board/base` and `record` | 5, 5ba |
| `commands/crew/give-up-worker.ts` | Ends a worker nobody can read, on a person's word. `closing.givenUp` lets every tick finish it | 5ba |
| `commands/claim-answers.ts` | What `claim take` says about whoever has a phase | 5ba |
| `crew/read-workers.ts` | The workers of a project as rows, for whoever only looks | 5 |
| `crew/rules/entering.ts` | What `claim take` does with the row it finds, and tabs | 5 |
| `crew/rules/merging.ts` | Whether the session that asks may merge a PR. Asked by `commands/pr/merge.ts` | 12 |
| `sync/keep-current.ts` | What every waiting session calls. Decides whether a round is due, holds the lease | 6 |
| `sync/round.ts`, `fetch.ts`, `tips.ts`, `rules.ts` | One round with the remote. It only reads | 6 |
| `sync/main-folder.ts` | The folder that has main open | 6 |
| `record/confirmed.ts`, `git-history.ts`, `event-rules.ts`, `confirm-write.ts` | Board documents in the hub, and one event per commit | 6 |
| `pr/seen-pulls.ts`, `pull-event-rules.ts` | Open PRs as last seen on GitHub | 6 |
| `crew/wait-shared.ts` | What the hub says, compared with what the last tick saw | 6 |
| `workspaces/clone-hub.ts` | How a command tells the hub what it pushed | 6 |
| `claims/claim-store.ts` | Confirmed claims in the hub | 6 |
| `claims/take-claim.ts`, `claim-attempts.ts` | Taking a phase on origin first, and what is left when no answer came | 8 |
| `claims/on-this-computer.ts` | How every command reads claims | 8 |
| `claims/release.ts` | Deletes a claim's ref, then its row | 8 |
| `commands/take-claim.ts`, `release-claim.ts` | The two commands: places, release hold, words | 8 |
| `sync/settle-attempts.ts` | The sender finishes or undoes attempts whose command is gone | 8 |
| `publish/held-commits.ts` | Commits that wait for a release, under refs of their own | 8 |
| `crew/settle-ended.ts`, `claims/release-rules.ts`, `claims/left-behind.ts` | Releasing the claims of ended sessions, why one stays, and what is left in its folder | 8 |
| `commands/crew/release-left.ts` | The same for people without a crew, when they open a spec | 8 |
| `publish/publications.ts` | How far publishing a branch's documents got | 8 |
| `workspaces/main-folder-turn.ts`, `publish/bring-main-folder.ts` | One at a time in the main folder, and moving it before a session reads | 8 |
| `record/unsent.ts` | The changes that wait, and how they stop waiting | 8 |
| `record/save-change.ts`, `with-unsent.ts` | Plans and saves one change, and what people see with it | 8 |
| `record/changes-here.ts` | How every command reaches them: save, what waits, let them leave, what was not kept. Swapped by tests through `seams` | 8 |
| `plan/send-first.ts` | For commands that change or judge the remote's board directly | 8 |
| `record/next-group.ts` | Which changes can go now, and what a waiting one holds | 8 |
| `record/sending-turn.ts` | Who sends, decided with the save | 8 |
| `sync/send.ts`, `sender.ts`, `sender-ports.ts`, `start-sender.ts`, `sender-main.ts` | One push, the loop around it, its Git and plans, who starts it, and the process | 8 |
| `sessions/news-rules.ts`, `news.ts`, `board-now.ts`, `listeners.ts`, `listen.ts` | What concerns a session: comparing, reading, how things stand, the rows, starting to listen | 9 |
| `hooks/after-step.ts`, `hub-news.ts` | Telling it. Codex: `hooks/codex.ts` | 9 |
| `sync/look-soon.ts`, `look-main.ts` | A look at the remote for sessions that only edit | 9 |
| `graph/needed-work.ts` | What a spec waits for, for the news and for `crew wait` | 9 |
| `sync/saved-edits.ts`, `added-lines.ts` | The copy of a folder's unsaved work: private index, what is left out, its ref | 10 |
| `sessions/saved-copy.ts`, `secret-rules.ts`, `unsaved-secrets.ts` | What a copy says about itself and its ref's name, and how a key looks | 10 |
| `sessions/set-passwords.ts` | Guesses whether a line sets a password without a known format. Only for unsaved edits | 10a |
| `sync/send-work.ts`, `sessions/phase-folders.ts`, `saved-edits-rules.ts` | When commits and copies leave, the row of each folder and whether its phase was lost, what is told | 10 |
| `publish/branch-rules.ts` | When a branch may move without anybody asking | 10 |
| `sync/turn-ended.ts` | What every end-of-turn hook calls | 10 |
| `sync/left-copies.ts`, `workspaces/folder-id.ts` | Where the files of an earlier copy are now, and which folder this is | 10a |
| `sync/outgoing-commits.ts` | What origin lacks, and whether a commit may leave: a key in it, or a Git LFS file that only a push with hooks brings | 10a |
| `sync/read-copies.ts`, `restore-edits.ts`, `context/saved-edits.ts`, `last-sign.ts` | Reading, showing and restoring somebody's copy, and when they last showed life | 10 |
| `workspaces/changes.ts` | The one reader of what is uncommitted and of commits no remote has | 11 |
| `close/facts.ts`, `gather.ts`, `scope.ts`, `plan.ts`, `plan-facts.ts`, `session-claims.ts` | What closing depends on, and who reads it. A failed read is said, never "nothing" | 11 |
| `close/open-point.ts`, `points.ts`, `verdict.ts`, `sentence.ts`, `also-here.ts` | Every open point with who settles it, and the one sentence. `ABOUT` in `open-point.ts` is the table | 11 |
| `commands/finish.ts`, `close/finish.ts`, `close/step-rules.ts` | Closing: the command and its ports, the order with its second look, and which steps are needed | 11 |
| `workspaces/why-folder-stays.ts`, `only-copies.ts`, `left-commits.ts`, `made-again-rules.ts`, `programs-in.ts`, `stays.ts` | The one rule for whoever removes a folder: what would be lost, what a tool makes again, which programs use it | 11a |
| `workspaces/kept-folders.ts`, `kept-folders-rules.ts` | Folders that stay, and what a person hears of them, once | 11a |
| `trees/remove-trees.ts` | Removes what `trees/prune.ts` found | 11a |
| `trees/sweep.ts`, `trees/folder-turn.ts` | Finished folders of every spec go by themselves, and never one that was just given away | 11 |
| `record/visible-documents.ts` | What people see, from confirmed and unsent | 7 |
| `sync/bring-up-to-date.ts` | The one place where a command asks the remote before it looks | 7 |
| `sync/shared.ts`, `record/shared-record.ts` | What the hub says about a project, in one look, and whether it is live | 7 |
| `sync/pulls.ts`, `pr/pull-answers.ts` | GitHub's half of a round, and its answers as they are kept | 7 |
| `plan/seen-prs.ts`, `record-seen-prs.ts` | The board's PR documents beside GitHub's PRs, and writing the difference after a round | 7 |
| `core/bring-commit.ts` | Brings one commit that another clone of this computer read | 7 |
| `tests/after-round.ts` | The round a test needs before it calls a command | 7 |

## Existing files touched

| File | Why we care | Ledger |
|------|-------------|--------|
| `runtime/package/candidate.ts` | Startup refuses when a file it lists, or any module's import, is missing | |
| `crew/overseer.ts`, `commands/crew/overseer.ts` | Who may run a crew | |
| `crew/independent.ts` | Ordinary sessions hold a row like workers | |
| `crew/wait-scope.ts` | What a waiting spec depends on | |
| `publish/sync-main.ts`, `publish/save-attempt.ts` | Moves main, second queue for documents | |
| `runtime/liveness.ts` | The one rule for "is it running?" | |
| `codex.ts`, `runtime/codex/invocation.ts`, `entry.ts` | How a Codex session types a command, who it is, and what it reads that Claude gets while the skill loads | 12 |
| `commands/published-status.ts`, `origin-status.ts`, `local-progress.ts` | `--published`, `--check-hosts` and `--local`, asked by `runForSession` for both apps | 12 |
| `launch/open-chat.ts`, `open-terminal.ts` | Where `launch` opens a session: the app of whoever asks | 12 |
| `sessions/own.ts` | Who runs a command, from its environment, for both apps | `gotcha-codex-identity-can-fail-open.md` |
| `crew/run-state.ts` | The run file, and the identity its workers are reserved with | `gotcha-a-run-identity-comes-from-its-file.md` |
| `crew/reservation-transaction.ts` | Lease, lock and compare around every worker change | |
| `crew/slot-store.ts` | The queue's file, with its boot and offer ids, around the rule | |
| `crew/wait-loop.ts` | Every wait goes through it | |
| `crew/coordinator.ts` | The process that keeps crews moving | |
| `record/ref.ts` | The board record on the remote | |
| `tests/runtime-boundaries.test.ts` | Enforces who may import whom | |
| `scripts/phase-tests.ts` (repo root) | Chooses what `verify` runs | |
| `board/load.ts` | The slow step many commands share | 7 |
| `board/folder-look.ts`, `workspaces/scan.ts`, `folders.ts`, `folder-rules.ts`, `folder-store.ts` | What each folder holds beside main, and which ones are read again | 7 |
| `board/main-behind.ts` | Why the main folder stays behind, for people | 7 |
| `core/spec-docs.ts` | A spec's documents on disk or in a commit. One from a commit has no `dir` | 7 |
| `mainline/main-documents.ts`, `committed-files.ts` | Main's spec documents in the hub, moved from tip to tip | 7 |
| `core/on-demand.ts` | An answer that is worked out when somebody asks, for a phase's text | 7 |
| `tests/committed-tree.ts` | Commits with files for a stubbed Git | 7 |
| `close/verdict.ts` | Decides whether it is safe to close | |

## External references

- [SQLite WAL](https://www.sqlite.org/wal.html), [bun:sqlite](https://bun.com/docs/runtime/sqlite)
- [fast-check](https://fast-check.dev), [Knip](https://knip.dev)
