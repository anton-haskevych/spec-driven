# Phase 3b code council · 2026-12-12

Scope — one execution slot derived from qualified capacity under existing leases. Three independent Codex reviewers launched together, static opinions only.

- layers, architecture maintainer — long-term maintenance, clean architecture and dependency direction
- safety, concurrency engineer — machine and workspace lease failures, invariants
- proof, test reliability engineer — smells, clean code, testability and zero-host evidence

Inputs were the adjacent capacity recon and preflight, phase-3b-managed-workers.md, technical.md:121–127, principles.md and the cited sources. All finished before implementation.

## Verdicts

| Question | layers | safety | proof |
|---|---|---|---|
| Overall | Conditional approval | Revise 1 and 3, keep 2 | Approve with stronger paired tests |
| What hurts | Projection drops evidence | Self-certified membership | Thrown probes can look like correct refusals |
| Change | Pure validation before projection, independently expected repositories | Verify qualified joins and lease after check | Trap runner and callbacks, remove only inventory, assert precise capacity failure |
| Biggest risk | Omitting quiet repository | Machine lease loss after refresh | Extrapolating to installed setup |

## Adopted

| Change to preflight | Verified reason |
|---|---|
| Pin expected membership separately from observed rows. Require explicit fresh, complete evidence for the exact machine, source set and repositories. Validate with validateCapacitySources in crew/worker-authority.ts before projection. | All three. runtime/codex/crew-worker-read.ts:102–112 projects aggregates. runtime/read-sessions.ts:18 invokes readers. |
| Keep directory validation, reservation enumeration and qualified joins separate. Check duplicate reserved sessions across repositories. | layers and safety. crew-registry-capacity.ts:19–38,128–135,176–193 and reservations-document.ts:46–67 only validate one document at a time. |
| Require a current-controller check from the injected port. Reject the old callbacks as participation evidence. Trap old refresh and runner attempts outside catches. | All three. crew-registry-read.ts:111–112,133 and crew-registry.ts:31–50. |
| Recheck the combined lease after successful policy callbacks. | safety. worker-authority.ts:124–127 can return after a callback invalidates the lease. |
| First red on successful verified absence with no roster, paired with omitted inventory refusal. Exercise fresh reads under both locks with five occupied and a sixth added between reads. Require exact refusal, unchanged bytes, and one persisted starting slot on success. | proof and safety. tests/crew-registry.test.ts:145–149 reuses the sample. reservations.ts:99–112 can also refuse before machine accounting. |

## Not adopted, and why

- No changes to the machine transaction outside this phase. As safety noted, managed-run-capacity.ts:19–24 checks again after commit but reservations.ts:78–88 only verifies workspace and bytes immediately before writing. Late lock loss can leave a reservation. Preserve it and flag this for the serialized owner. No claim about late-failure byte identity.
- No installed proof or paired writer relaxation. Unadapted registry callers must remain pending. Preserve the distinct paired private receipt trial through its existing explicit adapter contract, tested only through its intercepting doubles. No status observation or fixture changes.

No forks. The owner implements one capacity change and its regression proof. Run the focused behavioral test first, then the focused matrix, disposable Git check, typecheck, unchanged fast tier and diff checks.
