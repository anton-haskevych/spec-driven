---
needs: []
pr: E
---

# Phase 4h · Free stopped workers automatically and count capacity once

**Goal:** Keep the machine busy without turning job history, cleanup or another project's unanswered questions into permanent limits on new work.

**Outcome:** One request starts eligible work even after a crash or stale handoff. Only a worker that can still run, or a launch whose outcome is uncertain, costs a slot.

## Why change it

Anton asked for a “fix by subtraction” and housekeeping that an agent “does not even need to think about.” Start with the smallest rule that explains the incidents. Before keeping a check, identify the failure it prevents, what already prevents it and the evidence it needs. Remove redundant code and obsolete tests through their callers. Avoid a new service, operator command, reminder, background cleanup loop or second source of truth.

In 2.56.0 (`cfde02a0`) a tick checked handoffs, counted its own remaining workers present on the roster and filled its slots. A lost worker could protect its work without consuming another project's capacity. 2.63.0 added the machine limit for several overseers. 2.90.0 reserved before sending to prevent two controllers taking the last slot. In 2.93.6 ambiguous jobs also began counting. By 2.94.2 a tick could exclude a candidate on one count and launch could refuse it on a different count. The earlier [decision](../ledger/decision-ordinary-admission.md) already separates capacity and ownership.

## Files to touch

Follow the actual callers under `skills/spec/tools/`. These are starting points, not a file checklist.

- Selection and preview live in `commands/crew/tick-refill.ts`, `launch-session.ts`, phase 3's `readiness.ts` and `commands/ready.ts`.
- Check `crew/machine.ts`, `ordinary-capacity.ts`, `reservations.ts`, `background-admission.ts`, `independent.ts` and `retirement.ts` for the decision and its transaction.
- Inspect host evidence in `runtime/claude/job-inventory.ts`, `sessions/agents.ts`, `sessions/capacity-roster.ts`, `runtime/codex/native-crew.ts` and `worker-shutdown.ts`. Extend existing admission, native worker, readiness and restart tests where they exercise the real caller.

## Implementation guidance

### 4h.1 · One limit, one decision

Keep six execute workers across the machine and both hosts, including independent work, plus the current per-crew limits and separate babysitter cap. Helpers, reviewers and controllers do not each consume a worker slot. Apply lane, ownership and approval holds before selecting work. A held candidate must leave room for unrelated work.

Tick picks eligible work. Remove the independent roster cutoff and unused counts passed to launch. Share the same decision with ordinary admission, retries, independent execution and phase 3's read-only preview. Preview shows what would happen using the same inputs without writing, reserving or launching. Launch rechecks under the existing machine transaction and reserves before dispatch. A known refusal before send can release immediately. A lost reply still counts. Match one launch across its reservation, receipt and runtime record. A later generation or replacement must survive any late cleanup.

### 4h.2 · Automatic lifecycle

| Decision | Evidence and effect |
|---|---|
| Can this execution still run? | Count running, starting, independently resumable and genuinely uncertain attempts once. Verified non-dispatch or verified shutdown of the bound attempt, its helpers and commands frees machine capacity even with an invalid handoff. |
| Can this target be reassigned? | Independently check its claim, checkout, unpublished work, outstanding delivery and authority. Preserve the hold on this work even after the machine slot is free. |
| Is the phase complete? | Use accepted handoff, published tasks and approvals. Never infer completion or permission from a free slot. |

Use ordinary start, finish and restart. Recheck unresolved attempts before refusing capacity. Prefer a small current inventory and the existing launch identity. A stale snapshot must never resurrect a verified stop. Keep detailed transcript and Git review out of routine unrelated launches. Keep enough evidence to recover if the controller disappears between steps. Reuse the exact transaction and recheck identity before changing any record. A different project may determine occupancy without editing the original project's claims, approvals, job files or run.

Preserve terminal states including verified failure in host adapters. A saved question may outlive its worker. If the worker has stopped, a later continuation needs fresh admission. If it could wake without admission, count it until that possibility is resolved. Consult legacy metadata only for work outside reservation coverage. Distinguish a stale file from an actual process or pending execution. Neither age, a merged PR, a missing directory nor failure to observe the runtime alone proves termination. Preserve ambiguous starts and uncertain writers. Explain the precise reason, assignment and last relevant timestamp when it actually blocks progress. Do not call held or unknown entries active workers.

### 4h.3 · Replay the incident

Use disposable inputs with simulated hosts. Times below are Pacific in 2026. The six entries filled the machine before ordinary recovery. Preserve the evidence in [the original incident](../research/phase-4/2026-12-17-worker-brief-and-recovery.md) and [4g](phase-4g-verify-codex-helper-ancestry-during-crew-close-out.md).

| Assignment | Observation | Expected result |
|---|---|---|
| overseer-delivery 2, Dec 17 15:59 | Published, released, unloaded with ten helpers | Verify shutdown without reopening or archiving. |
| overseer-delivery 4b, Dec 17 19:51 | Same-turn correction, five helpers, published and released | Accept valid completion. Repeat tick leaves the successor intact. |
| competition-directory-enrichment 1a, Dec 17 16:00 | Workspace lease refused before pickup. No claim or work, no handoff. | Separate verified ended attempt from retry eligibility. Never demand a fictional handoff. |
| competition-directory-enrichment 8b, Dec 17 16:21 | Four of seven tasks done, partial handoff, eleven helpers. One helper interacted with its parent. | Preserve progress and gate. No false child cycle or repeated external action. |
| no-empty-value-gets-past 5, Nov 28 03:49 | Worker reaped, terminal failure at 17:28. All tasks done and PR #1409 merged. Decoder lost failed state. | Verified terminal failure costs zero even when old job and launch rows persist. |
| migration-reconciliation-rules 10c, Nov 17 05:39 | Parked and released at 06:22. Answer at 23:56, later workers completed phase, PR #1308 merged. Old record still blocked. | A proven stopped worker costs zero. Contrast an actually resumable blocked worker. |

Restart with all six old entries and confirmed termination. One normal request should fill eligible crew slots without a cleanup prompt. Contrast two vanished starts where only one is proven stopped. At five busy, race two controllers for the sixth slot. Keep an active helper or command, missing observation, an unexpected owner and an unconfirmed send protected. Stop the helper with a bad handoff and verify an unrelated worker can start, the original task remains held and replay cannot remove a successor. Compare preview and actual launch. Test the cheapest level that catches each failure and use real boundaries only where needed.

## Integration and release

Lane E can start independently. Coordinate with phase 3 on selection, and preserve 4e's wait and completion semantics when merging. Verify the combined branch. Keep this fix separable for a focused patch on released main, with 4g's helper fix. Exclude unrelated features, keep 4f deferred and preserve final PR review. The release owner verifies published and installed behavior separately. No live CRM changes, external rehearsals, manual job cleanup or launch of Claude.

## Deliverables

The board owns tasks 4h.1 through 4h.3. Record what was removed, which observable behavior remains protected and any genuine limits in the ordinary handoff.
