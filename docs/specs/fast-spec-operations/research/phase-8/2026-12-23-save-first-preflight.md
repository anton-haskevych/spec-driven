# Phase 8 preflight: save first, send later (2026-12-23)

Read against the code at f472430d. Paths start at `skills/spec/tools/`. The recon beside this note has the seam.

## Findings that change the plan

1. **`RECORD_LAYOUT` can't simply be raised.** `plan/upgrade-send.ts:19` and `plan/write-notice.ts:24` upgrade every spec below it from its files, and `record/layout.ts:23` calls such a spec not current. The board's layout and a spec's need two names.
2. **`min_writer` is written only into a new hub** (`hub/open.ts`, `bringUpToDate`). A higher `WRITER` in the code stops nobody. The move has to raise the stored number.
3. **A sender that reads "someone holds the lease, so I needn't do anything" can be wrong.** A round reads `unsent` in its middle (`sync/round.ts:41`). A row saved after that and before the lease goes back has nobody. The process that follows needs a lease of its own, and whoever gives it back looks once more.
4. **A marker that depends on the commit before it (`record/replay.ts:55`) is needed only because a retry made a new marker.** With one marker per change, made when it is saved, "did it land?" is "is there a commit with it between the hub's tip and the new one?". The walk that already reads those commits (`record/git-history.ts:24`) answers it, and the row goes in the transaction that stores them (`record/confirmed.ts:69`). `reconcileAttempt`, `includesAttempt`, `hasLanded` and the list of earlier commits go.
5. **A stamp older than the session's last one refuses the whole write** (`sessions/stamp.ts:78`). A change sent later would be refused for its own session's newer stamp. Sent later it goes without a stamp then.
6. **A claim can land without anybody asking `mayStart`.** Today that happens when the process dies between `pushClaim` and `startHold` (`commands/claim.ts:84`), and the next round adopts the claim (`claims/claim-store.ts:57`). So the attempt is saved before the push, and a round that finds it asks.
7. **`releaseOfEnded` would stall crews as it is** (`claims/release-rules.ts:27`). It keeps the claim of any ended session with edits. A crew starts its unfinished phase again in the same folder and tells the next worker about the edits (`crew-brief.md`, `commands/crew/tick-selection.ts:217` refuses while a claim is there). The rule is right for people's sessions only.
8. **The fence against older versions needs more than the number.** A 2.101.0 command checks `olderThanHub` when it starts and after each pause (`runtime/legacy-writer.ts:23`), then writes files. The import waits until no `workspace.legacy-<pid>` of a living process is left after the number was raised.
9. **`publicationScope` hashes the claims of the folder into its key** (`publish/save-scope.ts:35`). A claim that is released between two tries makes a save foreign to its own author. The key keeps checkout, branch, origin, command, spec and owner.
10. **Repositories without an origin have claims today** (`commands/claim.ts:117`) and nothing in the hub (`workspaces/clone-hub.ts:6`). Claims need the project of the common folder there.

## Who owns what

```text
command ── plan on what is visible ──> hub: row + event ──┐
                                                          │ unsent
round (holds the lease): fetch → store, landed rows go ───┤
                         → send: one commit per row, one push → store again
follower (own lease): waits its turn, runs rounds until nothing can be sent
claim take: attempt row → push → mayStart → claim row, attempt row goes
```

- **`record/unsent.ts`** keeps the rows: save, list, drop, note why. A store, so no Git (`tests/runtime-boundaries.test.ts`, row 2, gets it).
- **`record/send-rules.ts`** decides from values: what may go now, what a waiting tick holds back.
- **`sync/send.ts`** carries it out. It gets planners and the branch push passed in, as `technical.md` §1 says for `sync/`.
- **`claims/attempt-rules.ts`**, `claims/settle.ts`: what a round does with an attempt, and what happens to ended sessions' claims.
- **`claims/on-this-computer.ts`** is the one reader of claims for commands. The 14 file readers become its callers.

DIP: the round names no plan code. SRP: `plan/record-send.ts` has two actors today, the person who waits for an answer and the remote. It keeps the first.
DDD, names: *change* (what a person did), *row* (its place in `unsent`), *marker* (what finds it on the remote). "Intent", "entry", "attempt" and "outbox" go for board changes. A claim keeps "attempt".

## Guard blindness

- `runtime-boundaries.test.ts` holds only `crew-store`, `run-notes` and `claim-store` to the store row. `record/unsent.ts` has to be added there.
- `tests/simulator/sync.test.ts` lets every machine wake up at the end, so a change nobody follows would still arrive. A run must end without another command: only the follower may act.
- `verify` runs no real Git test. The tick through a real branch push needs one by name.

## Amendments

1. `BOARD_LAYOUT = 7` for `meta.json`. `RECORD_LAYOUT` keeps meaning a spec's current layout and stays 4.
2. Every row gets its marker when saved. The commit carries `Spec-Change: <marker>`. Rows of the old queue keep their old trailers beside it.
3. Landed rows go in `storeStep`, for rounds and commands alike.
4. Planning at save: on confirmed plus unsent. A refusal is told at once and nothing is saved. At send: again on what is confirmed. A refusal then drops the row and writes `change-dropped` with session, person and what it was.
5. A tick of code work saves its commit and pushes nothing itself. The round pushes the commit first. `offline` and `waits` keep it, `gone` and a rejected branch hand it back.
6. Order: a row that waits holds later rows that touch one of its documents, worked out on the view with the waiting rows in it.
7. At most one push of the board every 10 s per project: `synced.sent_at`. The same round pushes at most once and reads again when it lost a race, three times at most.
8. A push a server rule turns down is no lost race (`core/remote-push.ts:45`). The rows stay, the reason is kept with the round's problem.
9. The follower: lease `follow <project>`, a detached process with the coordinator's environment. It ends when nothing can be sent or after 30 minutes of failures.
10. Claims: attempt row before the push, removed with the claim's row. No answer: read once. There: ours. Not there: `Nothing was taken`, and the row stays a minute with the word that it is unwanted, so a push that arrives late is undone. Unreadable: `Don't know yet`, the row stays wanted.
11. Two kinds in `unsent` that no round pushes as a board change: `claim` and `publication`. `send` takes the kinds it has planners for.
12. Ended sessions: people's claims by `releaseOfEnded` with the folder's real state. Those of a crew's own worker go as today, because the crew goes on there.
13. The writer lease goes last. What stays of the dispatcher is `onlyLooks`, `olderThanHub` and the ownership check. The main folder gets a hub lease, which publishing from that folder takes too.
14. The import copies the crew move: row by row, news saved with the rows, one gate for whoever looks, killed through the real entry in a test.

## Defaults applied

- `record sync`, `record drop` and the command `sync-main` go, as §9 lists. `record status` stays and says what waits. Prep, create and review stop calling `sync-main`: the round moves the folder.
- Session documents keep being stamped with each change. They cost no push of their own, and phase 9 owns the `sessions` table.
- PR sightings stay direct writes after a round, compared anew each time. Through `unsent` they would be planned from evidence that is minutes old.
- `boardSession` goes completely, because nothing outside tests sets it.
- A change saved twice by a repeated command is two changes, as today.

## Forks for you

None. Where the phase and the code disagree, the outcome the phase asks for is clear.
