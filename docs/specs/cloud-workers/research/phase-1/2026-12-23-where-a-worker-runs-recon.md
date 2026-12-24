# Phase 1 recon: where a worker runs (2026-12-23)

One wave of two explorers (callers and judges; tests and fixtures), then the seam read by the implementer. Read only. Paths under
`skills/spec/tools/`, at 9c30362d.

## The seam

`crew tick` → `crew/actions/tick.ts:31` → for each row `lookAfter` (`crew/actions/look-after.ts:11`) → `workerPorts.liveness`
(`crew/worker-ports.ts:62`) → `look` asks the host → `livenessOfWorker` (`crew/worker-liveness.ts:9`) → `livenessOf`. Then `settle` →
`releaseEndedClaims` (`crew/settle-ended.ts:40`) for each claim of this computer → rows with the claim's session → `claimantOf` → liveness →
`releaseOfEnded` (`claims/release-rules.ts:33`) → the ref goes. Then the board is read and free phases start.

**What a cloud row does today**, without any change (row `host: "claude"`, session `cloud-1a2b3c4d`):

1. `hostId` (`worker-ports.ts:108`) cuts the id to `cloud`. Claude's list has no such job, so two minutes after `sentAt` it is `ended`.
2. `close` ends the row, `releaseEndedClaims` gives the claim back, and the same tick starts the phase again.
3. Without a row it is worse: `claimantOf` (`claimant.ts:17`) invents a local Claude worker that is ended.

**Who decides by host in `crew/` and `commands/crew/`**: `worker-ports.ts:64,89,104,108,114`, `worker-liveness.ts:11`, `gather-liveness.ts:11,20`,
`settle-ended.ts:101`, `launch-ports.ts:54`, `prepare-worker.ts:49`, `start-request.ts:21`, `message-text.ts:17`, `watch-crew.ts:83`,
`commands/crew/` `give-up-worker.ts:62`, `message-worker.ts:80`, `arriving-worker.ts:120`, `crew-commands.ts:36`, `phase-places.ts:140`. And readers of
old files, which can hold no cloud worker: `crew/move/` `settle.ts:43`, `old-crews.ts:66`, `old-reservations.ts:38,63,66`, `old-runs.ts:66`.

**Who judges a claim.** The five in `technical.md`: `crew/claim-evidence.ts:18` (a Claude session never asks about it), `claims/rules.ts:54` (missing
from the list = closed), `claims/live.ts:35,38` (not held), `claims/snapshot-status.ts:22` (ended), `sessions/dropped-changes.ts:30`. The board
(`board/load.ts:152`), `trees/prune.ts:110` and `context/worker-startup.ts:43` go through `claims/rules.ts` without evidence, so they are right as
soon as that rule is. Not in the list: `crew/claimant.ts` and `commands/crew/tick-crew.ts:179`, which says of any silent worker that it keeps a slot.

**Who counts.** `freeSlots` (`rules/slots.ts:98`), `fullCrew` (`rules/crews.ts:171`), and by themselves `crew-board.ts:112`, `preview-crew.ts:107`.

## Reuse

- `WorkerHost.listNow` already says "this host answers at once from a list". Three of the comparisons ask just that.
- `releaseOfEnded` is pure and the simulator uses it. What is not pure is everything before it in `releaseEndedClaims`: whose claim it is, whether
  that worker has its place, whether it was given up, whether its crew goes on.
- `saveRows` writes only changed fields and `addMissingColumns` adds columns by itself. A new column is one word in three places.
- The fixtures that build `WorkerHosts` are two: `tests/crew-fake-deps.ts:59` and `tests/lane-world.ts:51`. A cloud host that throws there is
  in every launch, tick, wait, message, give-up and takeover test at once.

## Simulator

`settleClaims` (`tests/simulator/computer.ts:121`) skips claims whose session it doesn't know, makes up a worker without a project, always says
`crewGoesOn: false`, and nothing checks that a session that works still has its claim. So freeing the claim of a running worker stays green.
`checks.ts:24` calls it wrong when a phase with edits loses its claim, but the real rule gives a crew's phase back with edits, because the crew goes on in
that folder. With the real rule that check has to ask whose edits they are.

## First tests

1. `tests/start-requests.test.ts`: a launch through `launchPorts` gives Claude and Codex exactly the saved request. Green before any change.
2. `tests/hub-worker-rows.test.ts`: a hub at schema 13 without the new column and with a row written as SQL reads back as the same worker.
3. Simulator: `a session that has its claim and works lost it` as a new check. Red when the rule frees a worker that runs.
4. `story`: a cloud worker that says nothing keeps claim and phase for hours while both crews tick. Red today, as traced above.

Command: `bun test ./skills/spec/tools/tests/<file>` from the root. No missing harness.

**Obstacles.** `tests/simulator/computer.ts` has 241 lines and `runtime-boundaries.test.ts` 249: new parts go into files of their own.
