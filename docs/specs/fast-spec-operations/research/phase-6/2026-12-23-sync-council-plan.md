# Phase 6: persona council on the plan (2026-12-23)

Scope: a new boundary between Git, GitHub and the hub, run by many short processes, that also moves a folder people work in. The risk is late work, false or missed wake-ups, and lost edits. Council: Martin Kleppmann (leases, late work, order), Linus Torvalds (what Git really does), Robert C. Martin (coherence across the whole use case, one owner per decision), D. Richard Hipp (tables, transactions, tests under odd orders), a SpaceX operations engineer (unattended nights, outages). Standing questions: maintainability Kleppmann, clean code and smells Torvalds, layers and clean architecture Martin.
Inputs: the recon and preflight notes beside this file, `technical.md` §1, §3, §9, §10. Opinions only. Torvalds ran his Git points in scratch repositories.

## Verdicts

| Question | Kleppmann | Torvalds | Martin | Hipp | Operations |
|---|---|---|---|---|---|
| Whole design | build, split folder ownership | right shape, wrong Git call for the folder | build, one ordering rule instead of three | build, with 1–4 | build, freshness and outage rules missing |
| `reset --keep` | recheck HEAD | drop, use a bridge commit | drop, same bridge | recheck HEAD | – |
| Record guard | noted tip | noted event | noted tip | tip compared inside the transaction | – |
| Outage | must be reported | – | – | must be reported | must never wake |

## Adopted

| What changes in the plan and where | Why |
|---|---|
| **One record rule.** Note the stored tip before the fetch. Inside the transaction it must still be that tip, otherwise the part is skipped and not marked fresh. Unchanged: walk when it is an ancestor, leave alone when the fetched one is older, otherwise read everything again with one event. A command that wrote walks or skips, never reloads (`record/confirmed.ts`) | Martin 1, Kleppmann 1, Torvalds 3, Hipp 1. Ancestry alone would write an event twice when a command confirms in the middle of a round, and would skip forever after a real replacement |
| **Commands can be late too.** `pushClaim` and `deleteClaim` note the newest event before the push and leave the hub alone when a newer *claim* event exists. A row is deleted only at its exact sha | Hipp 2, Kleppmann 2, Martin 1 |
| **Freshness per part:** `record_at`, `claims_at`, and each PR's own `seen_at`, set after that part was applied. A comparison needs its own part to be newer than `sampled` | Hipp 3, Kleppmann 3, Operations 2 |
| `sampled` is taken after the tick's last read. A confirmed record write also moves `record_at` | Operations 1: an answer given here 5 s after a tick would be skipped until the heartbeat |
| The wait compares again when the newest event or a freshness time moved | Operations 1 |
| **An outage never wakes anyone.** The wait goes on, and its heartbeat and the coordinator's status say since when GitHub can't be reached. Failed rounds are tried again after 60 s | Operations 3 and 4, meets Kleppmann 6 and Hipp 4: it is said, without a turn a minute |
| Network calls through `AsyncRunner`. The lease lasts 45 s, longer than its three limited calls, and is not renewed. Its row is never deleted, and one set far in the future counts as expired | Torvalds 5, Hipp 5, Operations 5, Kleppmann 4 and 7. `spawnSync` would block a renewal timer anyway |
| **Squash case:** build a commit with main's tree and both parents, move there with `fastForward`, then `update-ref main <tip> <bridge>` | Torvalds 1 (run), Martin 3. A commit made in between makes it refuse, and `fastForward` stays the only mover |
| A file counts as "no edit" only when its staged version is HEAD's or it is untracked. Compared by content first, so nobody's index is touched in vain | Torvalds 2 (run) |
| The folder step runs after the project lease is given back, under the workspace lease, and each waiter moves its own clone's folder only | Torvalds 5, Kleppmann. Less than "one holder serves every clone", and no second clone to fetch into |
| The answer "these commits are not in main" is kept per HEAD and tip, so it isn't worked out every round | Torvalds 7 |
| `pulls` holds every field a held PR is compared by, draft, review ids and hold label included. Settled PRs are not asked again | Martin 4, Operations 2 |
| `observePrs` is imported once in `keep-current.ts` | Martin 5: a caller that forgets it would blind everyone while it holds the lease |
| A hub failure after a landed push changes nothing for the caller | all five |
| The first load is a snapshot with one event | Hipp |
| Feature branches: their tips come with the same `ls-remote` and are stored with an event. Their objects come with the same fetch. No tracking ref moves | Hipp 7 and Martin 7 wanted them out, because nothing in phase 6 reads them and moving tracking refs weakens a bare `--force-with-lease`. The task asks for them and phase 7 reads them, so the harmful half goes |
| Tests: a command that confirms in the middle of a round, a command that sleeps between push and hub, a clone without the stored commit, an expired lease nobody took, a fresh fetch beside an old PR reading, a local answer right after the tick, two hours offline. Real Git: a squash-merged main, a staged edit, a commit in between | all five |

## Not adopted, and why

- **`pr wait` blocks the folder for 25 minutes, so list it under `observation`** (Martin 2). Not so: its polling runs in `betweenWrites` (`pr/babysit/poll.ts:21`), which gives the lease back. Checked in `workspaces/coordination.ts`, `suspend`.
- **Keep the hub out of `RecordPort`** (Torvalds 4). `writeRecord` gets nothing else that knows its clone, and about 30 callers would have to pass it. The port gets one optional `landed` callback, next to its other optional ones. The call sits in `writeRecord`, as he asks.
- **Report an outage by ending the wait** (Kleppmann 6). The overseer can do nothing about it. The heartbeat says it.
- **Landing returns its base** (Torvalds 3). Not needed, the walk starts from the stored tip.
