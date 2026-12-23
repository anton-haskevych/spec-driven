# Phase 8: persona council on the plan (2026-12-23)

Scope: changes are saved in one place and sent by another process, a store is moved for good, locks go. Council: Martin Kleppmann (what is true when replies are lost, long-term upkeep of the protocol), Robert C. Martin (coherence of the whole use case, layers, clean code), Kyle Kingsbury (which histories break it and whether tests notice), a store-migration engineer (older versions, kills, bad rows), Linus Torvalds (what can go, smells, data structures).
Inputs: the recon and preflight notes beside this file. Nobody ran anything.

## Verdicts

| Question | Kleppmann | Martin | Kingsbury | Migration | Torvalds |
|---|---|---|---|---|---|
| Build it? | yes, five corrections | yes, one sender too many | yes, two bad histories | yes, seven corrections | yes, two parts wrong |
| Marker per change, removed with its commit | keep | keep | keep | keep | keep |
| Every round sends | no fence | no | base must be the stored tip | | no |
| Claims and publications in `unsent` | own table | own tables | | no import of publications | own table, publication stays a file |

## Adopted

| What changes in the plan and where | Why |
|---|---|
| **Rounds only read. One sender sends** (`sync/send.ts`, lease `send <project>`): refresh, send, store, wait 10 s, look again. It sends the first change at once. `sent_at` goes. | A round's 45 s lease covers three calls. A slow branch push would make everybody's board old (Martin, Torvalds) |
| The save looks at the sender's lease in its own transaction and takes it when it is free or its process is gone. The sender gives it back in the transaction that finds nothing left. Whoever waits or looks starts one when rows wait and nobody sends. 30 failed tries end it, not 30 minutes. | "Looks once more" misses a killed sender, and a closed lid uses minutes up (Kleppmann, Kingsbury, Torvalds) |
| The base of a push is the hub's stored tip, read in one transaction with the rows. | A round can end without storing (Kingsbury) |
| **A release never overtakes the session's own changes.** `claim release` and the release of ended sessions first see that session's rows for the spec leave. If they can't, the claim stays and says why. Rows that wait for a release hold don't count, because that hold keeps others out too. | Today a tick lands before its command returns. Otherwise the other person sees a free phase with undone tasks (Kleppmann, Kingsbury) |
| A tick's commit is pushed from the clone in its row. When that folder is gone, the tick is handed back. | Only that clone may have the commit, and elsewhere the push reads as offline for ever (all but Migration) |
| What a waiting tick holds is judged by a change's own operations, without the session's stamp. A refusal while an earlier row of the same spec waits means wait. | The stamp is in every change, so one tick would hold everything (Kleppmann, Martin) |
| When the hub reads a whole record instead of walking commits, it searches that record's history for the markers of waiting rows. | After damage the rows are copied and the tip isn't (all five) |
| The event is written when the change is saved. Walking its own commit later writes none. | Twice the same news (Kleppmann) |
| **Claim attempts get a table of their own,** by the commit that is known before the push, with `wanted`. The command judges its attempt while its process lives, after that the sender. Whoever removes or changes the row first decides. A round never adopts a commit that is an attempt. | Two judges could disagree. A minute proves nothing (Kleppmann, Martin, Kingsbury, Torvalds) |
| A retry that finds its own unwanted commit on the remote replaces it by a new one, by its exact id. | Otherwise the claim that was just accepted is deleted (Kleppmann, Kingsbury) |
| An attempt is given up only after its push can't arrive any more in time and a later look didn't show it. | A look can be older than the push (Kingsbury) |
| **Publications get a table of their own** instead of the file. Old files are put away. One with unfinished progress is named, and publishing again compares contents. | Not a board change. The old key can't be carried over, and all 41 files in the three projects are finished (Migration). The file would be the last lock file of ours, so it goes too, unlike Torvalds proposed |
| Old trailers aren't carried over. | Production never wrote one (all) |
| The import has its own lenient reader. Rows refused with `OLDER_PLUGIN`, "is not on the board" or `waits` come in as unsent, others are named. An old `task add` whose text is on the board already is named and not sent. Markers of imported rows come from clone, number and text. | Good changes would be lost, Codex rows unread, and a second import would double them (Migration) |
| `min_writer` is raised by the move alone. Then the old exclusive lease is taken, then the import runs. The lease code moves beside the moves and goes with them. A clone whose crew move waits says so for board changes and claims too. | 2.100 knows no `min_writer`, and a look must stop nobody (Migration) |
| Claims: the remote decides. A file without a claim there is named, never pushed. Without an origin the file becomes the row. | Others see that phase as free (Migration) |
| Workers of 2.101 that still run are named with the way to close them, not waited for. | They can't tick any more and would hold a slot unseen (Migration) |
| "Its crew goes on here" is a value given to `releaseOfEnded`. | One rule decides, not its caller (Martin) |
| Also deleted: `record/controller-write.ts` with its wrapper, `managed-card-source`, the `managed` parameter and `replayTick`, `landed` in `visibleDocuments`, `claimListing`. | No writer or no use after this phase (Torvalds, Martin) |
| Names: the reader of claims lives in `claim-store.ts`. `claims/release-ended.ts` instead of `settle.ts`. `runtime/legacy-writer.ts` gets a new name when its lease is gone. | "Settle" means several things (Torvalds, Martin) |
| Fakes: `fakeOrigin` takes pushes with a base, and its effect (now, later, never) is apart from its answer. Changes append, so a double shows. After every step: each marker at most once on the remote, every saved change waits, landed or was reported, no phase free there while its last holder's changes wait. At the end only the sender acts. | Late arrivals and doubles can't be seen today (Kingsbury) |

## Not adopted, and why

- **Keep `publication-*.json` and only change its sender** (Torvalds): see above. A table row needs neither the digest nor the compare-and-swap of the file.
- **Release sets `releasing` and the sender deletes the ref later** (Kleppmann): the command would answer before the phase is free, and a hand-off couldn't be checked. It waits for its own rows instead, at most about 20 s.
- **Renew the round's lease** (Kleppmann): the round sends nothing now, so its 45 s hold. The sender renews its own.

## First test

As proposed, plus the reload: two changes leave in one push as two commits. The answer is lost and the hub's tip is forgotten, as after damage. The next look finds both, and nothing is sent again.
