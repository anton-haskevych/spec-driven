---
---

# Phase 3 · Recover stalled worker messages

**Goal**  Recover a worker follow-up after a timeout without guessing whether the worker received it.

**Outcome:** An overseer can continue independent work and reconcile the original message while retaining any unverified claim. High risk around delayed replies and controller transfers.

**Files to touch**  Start under `skills/spec/tools/` unless the path begins with `skills/`. `runtime/codex/{worker-message,ordinary-crew,native-crew,ordinary-history,worker-handoff,worker-pages,worker-shutdown}.ts`, `crew/{ordinary-picks,close-out-run,claim-recovery}.ts`, `tests/{crew-native-host.test,runtime-codex-rpc.test,crew-launch-receipt.test}.ts` and the worker sections of `skills/spec/{native-entry,oversee-crew}.md`.

## Implementation guidance

Start independently from [the one-thread timeout](../research/2026-12-20-wave-1-real-commands.md) and [contract 3](../technical.md#3-resolve-worker-follow-ups). Use simulated RPCs. Model an idle completion, a resume near unload, a late response, two healthy peers and one inaccessible worker. Also model the same worker active in another client. A successful connection cannot settle one send.

Recheck the run and assignment on each side of an interruption. Reuse the transport submission callback and verified history. Exercise a restored controller after transfer away and back. An older worker may have no follow-up receipt. A merged PR or last completed turn alone leaves the claim intact. Verify a supported recovery with sufficient evidence and a second observation with no extra message or release.

## Deliverables

The tasks are on the board: `phase tick fast-reliable-commands 3 <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

Keep the original worker, lease, holds and ownership intact on ambiguity. Never restart a shared daemon, write to a live worker or assume task, deployment or PR authority in a rehearsal. Phase 1 owns discovery. Use existing RPC interfaces without depending on a new shared collector.

Use the [project gates](../../_playbook/gates.md) and [release checklist](../pr-opening.md). Keep the timing evidence separate from the functional assertions.
