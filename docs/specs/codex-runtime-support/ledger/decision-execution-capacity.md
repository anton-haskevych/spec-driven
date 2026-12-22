---
kind: decision
applies-to: [general]
created: 2026-12-12T17:05:38-08:00
---

# Count execution workers and verify delegation by launch configuration

Anton approved the following correction on December 12. It supersedes 3d's per-root reviewer count and the corresponding part of the 3g preflight hold. Preserve the original research and results as historical evidence. The private 3g configuration correction landed before the split. Phase 3ga supplies shared capacity to the native start in 3g.

## What consumes a slot

The machine-wide maximum is **six execution workers** across repositories, runs and participating hosts. A smaller configured crew limit still applies. Count active and blocked execute workers and preserve starting or uncertain reservations. Reconcile duplicate evidence for the same worker. An overseer, recon delegate, persona reviewer, other helper subagent or tool invocation consumes zero execution slots. A babysitter uses its existing separate cap. A process taking its own execution assignment counts as a worker regardless of its label.

The plugin imposes no additional concurrency or tool-call quota on a worker's helpers. Preserve the harness's own limits, permissions and the required independent review steps. With five occupied execution slots, three active council reviewers do not prevent the sixth worker from starting. With six occupied slots, a seventh worker must wait.

## When to check

1. **Once per launch configuration.** Verify that this runtime can delegate from this kind of session. Reuse the result for subsequent workers with the same effective configuration. A standalone root and a nested agent may have different tools. Revalidate on a relevant runtime, launcher, permission or tool-configuration change, or contradictory evidence. Use existing capability evidence. Never persist a count of currently free reviewers as proof of support.
2. **At each assignment.** Recheck actual machine capacity and reserve the execution target and slot atomically. Verify controller, checkout, source, permissions and ownership as before. Do not challenge every empty root to demonstrate three spare reviewers. Do not start dummy subagents. Preserve independent evidence of the actual send, turn and reservation.
3. **During execution.** Run real independent recon and council at the prescribed steps. If the harness is temporarily busy, wait or retry the affected review within the owned session. If the required review cannot be obtained, report the precise hold before coding. Never substitute self-review, silently reduce the required panel or dispatch the phase twice. A temporary shortage does not prove a permanent lack of support.
4. **On recovery.** Follow the recorded owned turn. Do not require free reviewers to observe or recover a worker. Keep stale or ambiguous approval requests and uncertain ownership held. Never reuse a capability result as permission to send, release, approve or archive.

Phase 3ga owns machine participation. Phase 3g consumes that result for native execution. Phase 3gb handles attention and [isolates blockers](decision-blocker-isolation.md) independently. The ban on Claude calls remains in effect. Never infer an empty roster from an unavailable host.

## Narrowed on December 21 by dead-workers-never-block, approved by Anton

A blocked worker keeps its slot only while it can still be running. Once its process is confirmed gone, or its Codex turn finished with a verified shutdown, it has ended and its slot is free. An idle Claude process ends the same way once the worker took its claim and released it. See `../../dead-workers-never-block/ledger/decision-everything-holds-unless-ended.md`.
