---
gate: design
---

# Phase 4 · Reliable parallel startup and crew monitoring

**Goal:** Make ordinary parallel work reliable on Claude Code and Codex. Remove repeated startup work and let the overseer notice meaningful changes without continuously rebuilding the board.

**Outcome:** Claude Code and Codex workers claim once, avoid repeated startup work and surface blockers even when notifications fail. Inventory can resume once without disrupting hosting.

## Implementation guidance

Anton approved this design on December 17, 2026. See the [implementation contract](../technical.md#4-reliable-parallel-startup-and-crew-monitoring), [investigation](../research/phase-4/2026-12-17-startup-and-feedback-recon.md) and [admission rules](../ledger/decision-ordinary-admission.md). The board holds the task IDs and approval. Preserve Phase 1's shared limit, independent work and both host paths.

Start with the failing 2.93.6 sequence in `tests/crew-ordinary-git.ts`. The CRM inventory worker received a truncated context. Its second read failed with `writer protection: workspace lease held` while the controller bound hosting's checkout. Both appeared launched. Only hosting claimed. Pause the second reservation at a deterministic boundary and enter the first worker through its actual command path. Reverse the order too. Waiting for the entire tick before starting a worker misses the bug.

### Work in small steps

1. **4.2 · Admission.** Narrow only the conflict between verified, unrelated starts. Cover context, placement verification, join and take. Recheck the worker after admission. Assert two exact claims, no duplicate dispatch and no lost capacity. Exercise a contested sixth slot, same checkout, a late claim, writer transition and independent release racing retake.
2. **4.3 · Recovery.** Replay the original pre-claim refusal in a disposable run. Interrupt retirement around archive, reservation removal and run update. Restart and prove only one replacement can claim. Hold ambiguous sends, unfinished cleanup, prior claims and work requiring a real handoff. Check live inventory separately at [release](../pr-opening.md).
3. **4.4 · Startup.** Deliver the required context once. Reuse current enrollment and placement evidence. Exercise truncated delivery, a changed plan, missing banner, stale checkout, project checks before claim, PR policy, hooks and lane merge-back. Keep the ordinary user request unchanged.
4. **4.5 · Claim.** Compare scoped and full reads on the same snapshots for a joined phase, competing work, stale ownership and an open PR. Keep file-backed and independent execution working. Measure total command time and Git traffic separately from local assembly.
5. **4.6 · Reliable polling.** Start with events disabled. Cover blocked on entry, change between checks, answer while working, queue-only changes, remote-only progress, malformed or absent evidence, failure and recovery, retained terminal workers and restart. Prove pending work stays open.
6. **4.7 · Faster feedback.** Exercise the same cases with duplicate, reordered and missing notifications. Preserve polling deadlines, one wait and one decision per actionable change. Count worker reads, process launches and model wakeups in the quiet case.

### Where to start

Paths under `skills/spec/tools/` unless indicated. Follow the [code map](../code-map.md) to the shared handlers.

- Assignment and exclusion · `runtime/legacy-writer.ts`, `workspaces/coordination.ts`, `crew/reservations.ts`, `crew/background-admission.ts`, `crew/independent.ts`, `crew/machine-participants.ts`.
- Startup · `commands/context.ts`, `commands/join.ts`, `commands/claim.ts`, `commands/claim-push.ts`, `board/joined-activity.ts`, `plan/read-plans.ts`.
- Feedback and close-out · `commands/crew/wait.ts`, `crew/roster.ts`, `commands/crew/tick.ts`, `commands/crew/tick-ports.ts`, `crew/ordinary-picks.ts`, `crew/close-out.ts`.
- Host bindings · `runtime/crew-host.ts`, `runtime/claude/crew.ts`, `runtime/codex/ordinary-crew.ts`, `runtime/codex/native-crew.ts`. Align `skills/spec/execute.md`, `skills/spec/oversee-crew.md` and `skills/spec/native-entry.md`.

Reuse the clock and host fixtures for policy. Spend real Git and process setup on the ordinary entry, remote claims, interruption and publication boundaries. Assert preserved state on refusals. Leave unrelated scheduler cleanup, machine fairness and controller survival outside C.

## Deliverables

The tasks are on the board: `phase tick overseer-delivery 4 <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
