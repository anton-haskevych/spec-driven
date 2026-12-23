# Phase 8: where saves, claims and leases happen today (2026-12-23)

Two explorers and my own reading, on the spec branch at f472430d. Paths start at `skills/spec/tools/`. Nothing was run.

## What the phase file has wrong

- **There are no takeover receipts, release receipts or `handoff-intents/` any more.** Only the spec's documents name them.
- **Nothing writes managed (`schemaVersion`) claims.** `claims/managed-*.ts` only validate or derive a key.
- **The lost-reply check never runs in production.** Only tests set `boardSession` (`sessions/board-writer.ts:9`), so `firstPush` and the attempt are skipped (`record/outbox.ts:74`). A push without an answer counts as offline (`core/remote-push.ts:25`), is queued without evidence and planned again. `task add` can happen twice.
- **The writer lease keeps no two commands apart** (`workspaces/lease-admission.ts:36`). It protects two exclusive jobs, moving the main folder (`sync/main-folder.ts:35`) and moving crew files (`crew/move/move-ports.ts:33`), and it carries `olderThanHub` and the ownership check of the dispatcher.
- **Nothing checks for work left behind.** `releaseOfEnded` and `releaseClaim` run only in the simulator. `crew/settle-ended.ts` releases every ended session's claim.
- **Claims work without an origin today, the hub's helpers don't** (`workspaces/clone-hub.ts:6`).
- **`RECORD_LAYOUT` means two things:** the board's layout and the one below which a spec is upgraded from its files (`plan/upgrade-send.ts:19`). Raising it as it is would send every spec through that upgrade.
- **Raising `WRITER` alone stops nobody.** `min_writer` is only written into a new hub (`hub/open.ts`), so the move has to raise it.

## The seam

**A board change:** command → `sendRecordIntent` (`plan/record-send.ts:66`) → `sendIntent` (`record/outbox.ts:58`): flush, then `writeRecord` with the plan, else queue. Four callers more: a tick without an answer (`record-tick.ts:72`), `pushRecorder` (`record-push.ts:22`), spec fields and cards.
Direct writes stay direct, because their caller needs the answer: card add, import and load, plan apply and revise, join, session register and end, record export, release fields, spec branch start, PR documents.
**Readers of the queue:** `readPlans` lays it over the board. By themselves read it: `close/board.ts`, `crew/{edit-scope,last-look,file-stamps,read-release-situation}.ts`, `commands/crew/transfer-context.ts`, `runtime/codex/record-status.ts`, `plan/write-notice.ts`, `commands/record.ts`.
**The round** (`sync/round.ts:41`) fetches, stores and sends nothing. Its walk over the record's commits (`record/confirmed.ts:41`) sees every commit once, also those a command wrote (`confirm-write.ts`).

**A claim:** file first, then the ref, then the hub's row inside `pushClaim`, then the release hold (`commands/claim.ts:107`, `:84`). 14 production files read claim files. A hub row holds the text of the claim's commit, which has every field a file has.

**Publishing documents:** `publication-<branch>.json`, its sender found through the lease's marker (`publish/save-attempt.ts:82`).

## Reuse

- `unsent` and `change` write a row with its event in one transaction. No production code uses them yet.
- `visibleDocuments`, `INTENT_PLANNERS`, `withStamp`, `pushCommit`, `pushGateOn` stay.
- `mirrorTake` and `mirrorRelease` already know own, stale and foreign claims. They need only the hub in place of the file.
- `releaseOfEnded`, `releaseClaim`, `holdForRelease`, `runAction`.
- `oneByOne`, `moves`, `hearNews` and the kill test of the crew's move.
- `ownerNow` and `isOwner` (`workspaces/abandoned-lock.ts`) say whether a process still runs.
- A detached process: `commands/crew/background-ticks.ts:32`.

## Testing estimate

- **First test**, `tests/unsent-changes.test.ts`: two saved changes leave in one push as two commits. When the answer is lost, the next round finds both in the history, removes both rows and pushes nothing. Fixture: `hubFolder()` and `fakeOrigin()`, which needs a push that takes commits and a lost answer. Command: `bun test ./skills/spec/tools/tests/unsent-changes.test.ts`. It fails today because no round sends anything.
- `fakeOrigin` keeps whole file maps per commit and no commit text, so markers have to be added.
- `fakeRecord` tests reach the record through `seams.recordPorts` without a hub. About 20 files expect a change to land at once. They need one helper that runs a round.
- Claim tests write files in `spec-board/claims`: about 25 files. One helper has to put claims into the hub.
- Near 250 lines: `record/outbox.ts` (deleted), `commands/claim.ts` 231, `hub/change.ts` 201, `sync/keep-current.ts` 202, `plan/read-plans.ts` 186.
- Real Git tests are slow. At most three: a tick whose commit is pushed by the round, claims, and the move on a real clone.
