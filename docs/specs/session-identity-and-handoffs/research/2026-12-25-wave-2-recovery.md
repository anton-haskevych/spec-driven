---
date: 2026-12-25
wave: 2
lens: implementation
slug: recovery
brief: product-brief.md
---

# What survives a retry or a change of owner

*Source of record. Keep this snapshot unchanged. Paths start at `skills/spec/tools/` on `6268289d`. All probes used disposable storage or injected readers.*

## Verified

### Old senders and new notes

| Input to a sender | Observed with 2.102.0, 2.103.0, 2.108.2 and 2.108.3 |
| --- | --- |
| Extra expected value in saved note arguments | Known command failed the exact readback check and went to the drop list |
| Extra expected value outside the arguments | Old sender ignored it and cleared a replacement with the same recorded time |
| Unknown command for the new note | Old sender held it and could still plan a later tick on the same phase |

- Direct imports of the installed copies' `withUnsent` and `nextGroup` used a joined phase from `tests/fake-record.ts:24–26`. See `plan/plan-intents.ts:85–100` and `record/next-group.ts:46–55,72–96`. An unknown command contributes no touched paths. A held change alone did not wake the sender until the tip changed (`record/unsent.ts:54–71`, `record/sending-turn.ts:33–40`). Held rows are excluded from the wait before release (`sync/give-back.ts:46–56`).
- `hub/change.ts:64–83,205–218` and `hub/open.ts:96–113` already provide a machine-wide minimum writer check. In a throwaway hub, the cloud transition stopped both new opens and writes from an already-open 2.103.0 connection. Its reads still worked. See [why a constant alone did not work](../../fast-spec-operations/ledger/gotcha-min-writer-has-to-be-stored.md#L9).
- A send may reach the branch callback during planning before recording its result (`sync/send.ts:51–69`). A transition must account for the sender already in progress, including `record/sending-turn.ts:24–54` and `sync/sender.ts:29–41`. An empty local read must not force a restart.
- `plan/ops/field.ts:29–38` compares only the value an author saw. `record/plan-writes.ts:73–80` compares a whole document, which also changes with unrelated ticks. `plan/ops/phase-state.ts:68–83` distinguishes identical body and actor from identical body with a different author. The previous actor matters for comparison, never as an exclusive right to clear.
- `record/save-change.ts:36–54` receives the plan separately from the saved arguments. `record/with-unsent.ts:9–13` and `record/next-group.ts:46–55` pass arguments and actor without facts. The sender calls `bring` even on a waiting path. Check original evidence before any of these effects. `sync/send.ts:84–98` and `record/unsent.ts:74–79` delete a dropped row and leave a notice. `record/change-words.ts:7–17` abbreviates long text. A notice alone cannot recover the full edit.
- Historical import at `old-files/old-changes.ts:19–38` accepted a malformed explicit actor as absent, a mismatched host and a conflicting session in synthetic inputs. A legacy session-only tick is valid. `old-files/landed.ts:32–53` checks already-landed writes before inferring an actor. Moved files and notices already survive refusal. Preserve the original marker through retries (`record/confirmed.ts:48–83`).

### A phase changes machines

- Using `hubFolder`, `fakeRemote` and the setup of `tests/give-back.test.ts:24–52`, close A, replace the remote claim, refresh the local claim, settle the folder and run `giveBack`. B kept the claim with a distinct token and lost it with the same token, even when the two people differed. A's own ordinary release worked. `sessions/closings.ts:12–18,36–43` already carries the machine and person. The lease at `claims/release.ts:11–23` protects movement after selection only.
- With A still active, the collision suppressed `newsOf`, bypassed `lostPhaseOf` and reached both a folder push spy and the stubbed Git push for a code tick. Different tokens blocked both and saved the copy. No real push. Check `plan/record-tick.ts:29–36`, `plan/push-gate.ts:25–41`, `sync/sender-ports.ts:112–121`, `sync/send-work.ts:116–122`, `sync/why-commits-wait.ts:13–18` and `close/origin-seen.ts:45–50`.
- A voluntary return marks the folder released. Prior saves can still leave. A successor on this computer can continue while they do. Preserve both this case and the distinct displacement case at `tests/simulator/two-people.test.ts:170–179,307–326`. A former personal session can leave a note. An ended crew worker loses its write rights. See [the documented limit](../../fast-spec-operations/technical.md#L422).
- `sessions/listeners.ts:39–45` wakes on a changed claim commit. `sessions/board-now.ts:43–45` loses machine and `sessions/news-rules.ts:82–85` suppresses matching tokens. Older events cannot always identify a machine (`claims/claim-store.ts:103–104,117–135`). Preserve uncertainty. The separate simulator report on card c19 is not established as the same failure.
- `crew/assignment.ts:35–44` extracts positions before filtering flags. `commands/claim.ts:36–40` parses in the other order. The `crewInHub` dispatch fixture supplied an assignment with a trailing takeover flag but none with a leading flag. `dispatch.ts:91` uses this distinction. No actual takeover was attempted. The person's override stays available in both forms.

### Board observations

- An injected empty daemon page plus a current local registration and claim produced an unknown holder, no person-session row, no warning and a star on an unrelated ready phase. Without the reader, the unknown remained, the warning appeared and the star disappeared. `runtime/codex/scan.ts:30–52` reports completion of its own list. Desktop can be missing from that list, as [observed previously](../../_ledger/gotcha-a-codex-thread-has-one-writer.md#L9).
- `runtime/codex/daemon.ts:13–22,30–50` and `runtime/codex/probe-rpc.ts:34–47` validate the local connection. `scanLoaded` retains partial results. `openThreads` discards them on failure. `runtime/codex/overseer-chat.ts:44–53` looks up one known thread without a workspace. It cannot enumerate Desktop. No live Desktop inventory was tested.
- Current registrations under 24 hours require local coverage. Seven days of documents are retained for other display needs (`sessions/list.ts:18–39`, `board/load.ts:193–203`). A document names the app, machine, last write and sometimes a spec. The claim supplies the phase. Keep evidence from different machines separate. `board/session-attribution.ts:22–38` scopes observations by deepest registered workspace before filtering.
- `board/model.ts:91–93` reserves coordination for crew selection when only the file overlap failed. `commands/crew/start-check.ts:155–165` can turn that into permission to proceed. Show the known overlap independently of this permission. Test ordinary ready text, filtered JSON, page and crew candidates separately.

## Reuse and limits

Reuse the existing holder checks in `claims/take-claim.ts:37–38` and `commands/release-claim.ts:28`, the scoped reader contract, the existing saved-change transaction and the marker reconciliation. Exact author comparisons stop at the available evidence. Historical bare IDs, registers and session stamps cannot prove authority. No change to who can take work, who can approve it, or which cloud provider runs it.

## Still open

Design choices concern the scope of a restart if saved note arguments change, how to preserve a rejected change for recovery, and the words used when a session cannot be observed. Test an old sender already running during transition. The probes establish the current failure modes only.
