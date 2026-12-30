# Phase 7aa: persona council on the plan (2026-12-30)

Scope: a new outbox for claims on a hub that older versions share, with a protocol against origin. Council: Kyle Kingsbury (interleavings), Martin Kleppmann (coherence, layers, clean architecture), Linus Torvalds (smells, clean code, what can go), a staff engineer who runs six overseers (maintainability, older versions, tests).
Inputs: the recon and preflight beside this file. Opinions only. Nobody ran tests.

## Verdicts

| Question | Kingsbury | Kleppmann | Torvalds | Operations |
|---|---|---|---|---|
| Own table, one view, one sender | fits | fits | fits | fits |
| Ready to build | after 3 fixes | after 4 fixes | after 2 fixes | after 2 fixes |

## Adopted

| What changes in the plan and where | Why |
|---|---|
| **Until origin answers, nothing about an unsent claim goes into a table that older versions read.** A give-back is kept on the unsent row (`given_back`). Its closing is made in the change that moves the row to `claims` | All four. An older sender forgets a closing without a claim (`sync/give-back.ts:67`), and the claim would stay for ever |
| `phase_folders` is written when origin decided, won or lost. `turnEnded` keeps reading `claims` | Kleppmann, operations. An older sender drops a tick of a folder without a claim (`sessions/phase-folders.ts:153`, `sync/tick-commit.ts:20`) |
| Each row has an id. Marking, moving and deleting name it, and nothing is pushed when marking changed no row. A replacement inherits `pushed_at` | Kingsbury 3 |
| Moving a row writes `claim-taken`, so a round that began before keeps off | Kingsbury 2 |
| `saveAttempt` refuses in its own transaction when an unsent claim is there | Kingsbury 4, Kleppmann 1 |
| Origin has a claim that is one of our own attempts: wait, it is no loss | Kingsbury 4 |
| Winner stored and our row deleted in one change, with the line for the overseer | Kingsbury 5, operations 4 |
| Untried, and it replaced only people on other computers: giving back deletes the row, and their claim shows again | Kingsbury 6 |
| `storeClaims` skips our own unsent claim. Only the sender settles it | Kleppmann 6 |
| `claimsIn` answers from the view, `confirmedClaimsIn` from origin's mirror. `releaseClaim` refuses an unsent row | Kleppmann 5, operations 5 |
| Names: `replaces`, `pushed_at` | Torvalds 7 |
| The sender starts also without a turn, and the place to wait is named by `SCHEMA` | Kleppmann 4 |
| Goes away: `Taken.pushed`, "unknown" and "nothing" answers, `refuseHeld`, `giveUpAttempts`, the live delete for projects with an origin, the push in `claim-push.ts`, `replaces` in `takeOnRemote` | Torvalds 4, 5 |
| Tests: a round between "line up" and the send, an older `giveBack` and tick on the same hub, two takes on one stale look, a crash before the push, a late push after a take-over and release | all |

## Not adopted, and why

- **A trigger that aborts an older version's attempt** (Torvalds, Kleppmann) — `refused()` throws constraint errors on (`hub/problems.ts:29`), so the older command would crash after it took its place on this computer. When GitHub is away an older version can't take anything. Otherwise the window is seconds, origin decides, and the one who lost is told.
- **A process and lease of its own for claims** (operations 3) — an older sender leaves once it has nothing, and the new one waits for that. The cost is a delay of minutes, which is allowed.
- **Waking the overseer when a release took a claim back** (operations 4) — the worker hears it and stops, which wakes the crew. The line comes with that tick.
- **`takeHere` for both cases** (Torvalds 3) — another table, the attempts and `replaces` would make it a function with a switch.
- **Crews release the claims of ended sessions in the background** (Torvalds 6) — those starts wait for GitHub anyway to check the phase. An unsent claim goes the new way there too.
