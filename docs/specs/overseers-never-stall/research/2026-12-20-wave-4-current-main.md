---
date: 2026-12-20
wave: 4
lens: implementation
slug: current-main
brief: product-brief.md
---

# What changed on main before creation

*Immutable research for the [approved brief](../product-brief.md). Paths start at `skills/spec/tools/` unless otherwise stated.*

## Verified base

Synced main through 7c3fcb5d (#121) and the revised brief at 8b7a5e95. The planning session uses a pinned 2.97.21 installation. Source and installed code differ. Recheck actual worker revisions at execution. This is a source audit, not a rerun of the [isolated lab](2026-12-20-wave-3-isolated-experiments.md).

- #119 optimizes author publication discovery. Ordinary crew still checks the main checkout and opens its own connection in `runtime/codex/ordinary-crew.ts:54–85`. #121 adds author-save recovery, not a credential for a scheduler.
- Codex requires a busy root or a process-bound Desktop witness in `runtime/codex/native-crew.ts:60–86,111–137` and `desktop-caller.ts:19–101`. Claude checks a busy, nonparked session in the same checkout in `commands/crew.ts:35–43`. `runtime/crew-host.ts:19–59` binds an asynchronous call. `sessions/own.ts:12–16` still checks the environment. Losing that binding can select the wrong adapter through `commands/crew/runtime.ts:12–27`. No current ordinary path authorizes a fresh idle tick.
- `commands/crew/controller.ts:13–40` checks controller identity. The revision rotates on transfer and handoff, not on ordinary pause. `crew/background-admission.ts:34–64,143–150` and `crew/launch-recovery.ts:25–33` also check who acts. `commands/crew/tick.ts:76–157` releases its original control lock before refill. A delegated decision needs to remain current through the last effect, including placement, retirement and sending.
- A tick with launch suppressed can still synchronize PR records, retire claims and stop ended Claude jobs (`commands/crew/tick-ports.ts:26–44`, `board/load.ts:182–197,234–236`, `commands/crew/tick-retire.ts:49–69`). In #120, a worker status check can reconcile a prior input and remove a capacity lock (`runtime/codex/ordinary-crew.ts:127–146`, `worker-status.ts:41–45`). Neither route is a pure event reader.

## Capacity and interruption

The Group C paths inspected at ea72d13a match merged #120. `crew/ordinary-recovery.ts:17–63` compares the worker and follow-up version across a stopped-worker observation. `crew/ordinary-capacity.ts:113–128` refuses a stale discount. Execution resume takes another route in `runtime/codex/worker-message.ts:97–139,166–181`. It excludes its own matching row, rechecks room and uses the global capacity token until exact readback in `worker-message-receipt.ts:49–114`.

Two failure hypotheses need controlled reproduction. First, a process can exit after taking the global lock but before possible dispatch, or after removing the lock and before persisting the observed result. A missing callback does not settle either case. Second, an older allocator may carry an old stopped observation across a successful resume and unlock. With five other workers it could count only five when six are running. This is a possible interleaving, not a production incident. The [existing measurement](../../fast-reliable-commands/research/phase-3/2026-12-20-3.1-measurements.md) proves exclusion while the token is held only.

## Reuse and limits

Keep the existing machine membership, admission transaction, run generation, controller checks, launcher identity, worker receipts and shutdown proof. Exercise real ordinary callers. The installed-delegation and managed-tick test helpers do not supply a production coordinator. Retain the bounded compatibility behavior until every participant can honor the new rules. No scheduling or release command ran in this audit.
