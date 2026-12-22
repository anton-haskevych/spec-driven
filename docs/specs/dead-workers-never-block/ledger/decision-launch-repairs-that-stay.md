---
kind: decision
applies-to: [general]
created: 2026-12-22T02:15:23-08:00
---

# Settlement closes workers. What repairs a launch without a worker stays

Settlement judges a worker. A launch that was never sent, or whose reply was lost, has none, so it reads as "not started yet" or "never confirmed" and would hold for good. On December 22 each old repair was switched off and its original replay run on the new path alone.

| Repair | Stays because | Replay |
|---|---|---|
| `unplacedTab` in `recoverLaunches` | a tab that was reserved and never placed names no session | `crew-ordinary-capacity`, "named reconciliation releases only its unsent tab…" |
| `releaseUnplacedTab` in `startIndependent` | the same tab, when `launch execute` runs again without any crew | same file, "a failed design tab placement can retry…" |
| `recoverReceipt` | a Codex worker is found by its first input. Settlement closes it from then on | `crew-launch-receipt` |
| `unboundStart` | the launcher stopped before it had a folder | `crew-worker-restart`, `crew-preparation.ts` |
| `unsentPreparation`, `confirmedNonSend` | a folder without a thread, a thread without a message | `crew-worker-restart`, `crew-unsent.ts`. They had none before |
| `interruptedRetirement` and the journal | every close uses it. Older versions write it too | `crew-settle-launch` |
| `endedLaunchKey` | see below | `crew-capacity-restart` |

**`endedLaunchKey` is not the release fact.** It marks a launch whose reservation stays, so that a worker resumed by hand cannot come back into a slot that was given away. The launch can belong to another run, which this session may not close. `LaunchReleased` is written once, when the reservation goes, and its `endHead` and `doneTasks` decide about the next try. Written early, both would be frozen too soon.

**Gone:** `pruned-execution.ts`, `close-out-run.ts` and `verified-handoff.ts` in phase 4. In phase 6 `runtime/codex/bootstrap-stop.ts` with `stoppedBootstrap`: it recovered a start saved without its thread, and the one write that saves a start always saved both. Also the check that an unsent launch came from the same plugin release, which held it for good after an upgrade.

**Added:** a launch that is refused before anything was issued gives its reservation back itself (`cancel(true)` in `crew/background-admission.ts`). Later nobody could tell.

**Still held, on purpose.** A Claude launcher that died between binding the folder and the reply, when no single job fits. `launch --bg` outside a crew in the same moment. A Codex babysitter that got a folder and no thread. Nobody can say whether these were sent. The tick prints `Dispatch unconfirmed`, and the guide says what to look at.

**Known and bounded.** The job of a closed worker is stopped after its reservation is gone. A stop in between leaves an idle job that takes a slot until Claude ends it, within the hour.

**Lines** of the repair files (the eight in `crew/` and `bootstrap-stop.ts`): 891 before this spec, 552 when phase 6 began, 495 after it. Phase 6 took 62 lines net out of the tools, not the 200 to 300 that were planned: most of that went in phase 4.
