# Phase 6 · Personal preflight for H4

Inputs are the adjacent recon, H4 contract, phase 6 handoff and engineering principles.

| Concern | Finding and amendment |
|---|---|
| Clean code and layers | H4 runtime/codex/worker-group-command.ts:16–28 owns exact shell representation. Reuse it for the bootstrap instructions and carry the explicit no-tail claim pack inside witnessedStep. Keep shell examples, gate argv and process checks separate. |
| Clean architecture | publish/managed-lane.ts:40–91 already threads the verified claim context through prepare and send. Reuse release-check.ts roster matching at each check with current helper reports from the worker. Ordinary lane occupancy and missing helpers remain strict. |
| Domain | S worker-group-proof.ts:87–145 needs a live command and an independent observer before effects. T joined-crew.ts must avoid stopping on transient lock movement during that exact turn. Protect polling, archive readback, cleanup and stale prompts. |
| Testability | Raw packaged tests should run distinct controller and worker CLI processes in the real disposable lane, with only external native and kernel observations recorded. Assert exact red/green, task, command history, helper, archive and retirement outcomes. Preserve H's earlier legacy command coverage and keep missing witnesses held. |

Use the approved isolated project and one user request only. No plugin or OS settings changes, no broad process control or reclassification of unknown work.
