---
---

# Phase 3 · Recover stalled worker messages

**Goal**  Recover a worker follow-up after a timeout without guessing whether the worker received it.

**Outcome:** An overseer can continue independent work and reconcile the original message while retaining any unverified claim. High risk around delayed replies and controller transfers.

**Files to touch**  Start under `skills/spec/tools/` unless the path begins with `skills/`. `runtime/codex/{worker-message,ordinary-crew,native-crew,ordinary-history,worker-handoff,worker-pages,worker-shutdown}.ts`, `crew/{ordinary-picks,ordinary-capacity,ordinary-recovery,close-out-run,claim-recovery,pickup-evidence}.ts`, `tests/{crew-native-host.test,runtime-codex-rpc.test,crew-launch-receipt.test}.ts` and `skills/spec/oversee-crew.md`. The existing worker message rules in `skills/spec/native-entry.md` stay in force. Leave edits to that guide to phases 4 and 5.

## Implementation guidance

Start independently from [the one-thread timeout](../research/2026-12-20-wave-1-real-commands.md) and [contract 3](../technical.md#3-resolve-worker-follow-ups). Use simulated RPCs. Model an idle completion, a resume near unload, a late response, two healthy peers and one inaccessible worker. Also model the same worker active in another client. A successful connection cannot settle one send.

Exercise a listed worker timing out inside full inventory and an unloaded one timing out during targeted inspection. Keep discovery failures visible even if the crew never reaches its inspection loop. Hold one simulated read open while an already authorized peer action completes. Assert ordering without a timing threshold. Keep the stalled reservation counted and require full evidence for any new allocation. At full capacity, call `reserveOrdinary` while a lost resume reply leaves only the old terminal turn visible. Recheck pending delivery when using stopped-worker results, including across runs and transfer. A stale shutdown must never discount the worker. Verify that a peer pinned to the earlier package can still read its assignment.

Use ordinary controller dispatch with a disposable run, assignment store and simulated transport for the [interruption and transfer cases](../technical.md#recovery-after-process-exit-in-phases-2-and-3). Check pause, changed claim and controller transfer before delivery. Keep ordered item tests at the helper level.

Race two requests from one controller at the same boundary. Interrupt between frame send and callback, reopen through the ordinary observation path and count one frame across both requests and recovery.

Extend the active-turn fixture in `tests/crew-native-host.test.ts` with ordered item pages. An old identical input cannot confirm a steer. Reveal one attributable new item beyond the saved boundary and verify reconciliation without another send. Use `worker-observe.ts` for item traversal patterns. Turn summaries and the first input alone cannot show a later steer.

Recheck the run and assignment on each side of an interruption. Reuse the transport submission callback and verified history. Exercise a restored controller after transfer away and back. An older worker may have no follow-up receipt. A merged PR or last completed turn alone leaves the claim intact. Verify a supported recovery with sufficient evidence and a second observation with no extra message or release.

## Deliverables

The tasks are on the board: `phase tick fast-reliable-commands 3 <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

Keep the original worker, lease, holds and ownership intact on ambiguity. Never restart a shared daemon, write to a live worker or assume task, deployment or PR authority in a rehearsal. Phase 1 owns discovery. Use existing RPC interfaces without depending on a new shared collector.

Use the [project gates](../../_playbook/gates.md) and [release checklist](../pr-opening.md). Keep the timing evidence separate from the functional assertions.
