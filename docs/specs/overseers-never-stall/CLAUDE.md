---
created: 2026-12-10T14:06:44-08:00
updated: 2026-12-20T19:10:00-08:00
status: draft
area: [tools, sub-commands, hooks]
domain: [spec-workflow, runtime-integration]
scope: [feature, improvement]
related:
  - oversee-crew-spec: Retain the existing overseer workflow, run files and worker responsibilities.
  - overseer-delivery: Build on scoped polling, readiness and controller transfer. Keep the retired wake proposal as history.
  - fast-reliable-crews: Reuse placement, launch recovery and independent worker evidence.
  - fast-reliable-commands: Preserve fresh caller verification and the merged worker follow-up protections.
  - ship-completed-phases: Respect release holds and continuation decisions through the same scheduling paths.
  - codex-runtime-support: Keep native host and installed package boundaries intact.
---

# Overseers Never Stall

**Option B.** A local coordinator keeps authorized crews moving after the model finishes its reply. It verifies work, shares six execution places fairly and schedules routine successors. The overseer handles judgment, exceptions and user decisions. No new command for Anton.

## First useful result

Start [phase 1](phases/phase-1-run-authority.md) with the [yield experiment](research/2026-12-20-wave-3-isolated-experiments.md). The first worker is still busy when the overseer finishes its reply. After the handoff, a second worker must start exactly once **without another overseer turn**. An open shell or a listener receiving a notification cannot establish this. Prove the same path refuses a revoked run.

## Work order

| Phase | Owner and deliverable | Handoff |
|---|---|---|
| [1 · Keep a run moving after the reply](phases/phase-1-run-authority.md) | A · Coordinator lifecycle, narrow authority and one routine successor | Ship independently. Verify A on main before B and C edit. |
| [2 · Wake only affected crews](phases/phase-2-targeted-wakes.md) | B · Signals, scoped reads and missed-event recovery | Parallel with 3. Own the observer and wait loop. |
| [3 · Share six slots fairly](phases/phase-3-fair-slots.md) | C · Machine-wide FIFO, admission and unused offers | Parallel with 2. Own demand, queue and reservations. |
| [4 · Automate routine scheduling](phases/phase-4-routine-scheduling.md) | D · Combine verified wake-ups and fair turns with ordinary execution | After 2 and 3 reach the integration branch. |
| [5 · Recover ownership and work](phases/phase-5-recover-runs.md) | E · Restart, transfer, interrupted effects and upgrades | After 4. Exercise stranded and live work together. |
| [6 · Share observations and explain waits](phases/phase-6-shared-monitoring.md) | F · Share equivalent reads and expose useful status | After 5. Compare complete workflows and verify teardown. |

On a fresh named run, use `--ship-alone A` at initial start. Read [the release handoff](pr-opening.md) before the first refill. Groups B through F are lanes of the final PR. Keep the actual saved layout on resume. Never wait for a phase's own merge or installation to finish that phase.

## Working references

- [Approved brief](product-brief.md) and [design](design.md) define the experience and the decisions. The [technical contract](technical.md) defines authority, events, ordering, recovery and evidence.
- [Progress](progress.md) points to card c2's board plan. Use the board for current task IDs, edges, claims and holds. The [code map](code-map.md) and [ledger](ledger/INDEX.md) grow during execution.
- Start with the [seed](seed.md), [caller map](research/2026-12-20-wave-1-wait-and-admission.md), [signals](research/2026-12-20-wave-2-signals-and-demand.md), [experiments](research/2026-12-20-wave-3-isolated-experiments.md), [merged code](research/2026-12-20-wave-4-current-main.md) and [fixture map](research/2026-12-20-craft-coordinator.md). The [original investigation](investigation.md) records earlier proposals. FIFO supersedes fewest-workers-first. The repository-only draft is rejected.

## Relationship to code

Read the [review](reviews/2026-12-20-delegated-scheduling.md), [overseer guide](../../../skills/spec/oversee-crew.md), [Codex binding](../../../skills/spec/native-entry.md), [real tick](../../../skills/spec/tools/commands/crew/tick.ts) and [project gates](../_playbook/gates.md). Source, the installed package and a live worker's pinned revision may differ. This plan starts no process and grants no release, deployment or cleanup permissions.
