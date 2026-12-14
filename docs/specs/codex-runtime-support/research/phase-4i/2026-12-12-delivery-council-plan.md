# Phase 4i code council · December 12

Scope covers the published file invitation, verified panel retirement and one shared findings attempt. Three independent read-only Codex seats reviewed the adjacent recon and personal preflight before coding.

## Verdicts

| Question | Integration architect, layers and maintainability | Recovery engineer, failure handling and clean code | Test engineer, fixture fidelity and smells |
|---|---|---|---|
| What hurts? | Using a fresh reader as reviewer | Rollback permits a duplicate send | A dropped reply after delivery masks missing attempt protection |
| What changes? | Separate the original review and publication turns | Persist the exact attempt before sending | Use three distinct native roots |
| What bites? | Missing delivery before a failed reply | Stale evidence after async reads | Reusing closures across recovery |

## Adopted

| Amendment | Why |
|---|---|
| Reuse the author snapshot reader separately from the active author check. Recheck original routed input, report deliveries and checkpoint files. Give the published route separate instructions. | author-bridge.ts:164 and review-history.ts:73 assume different live roles. |
| Fence by stable source identity before transport. Compare the attempt contents and live destination in a new reader. | managed-review-result.ts:130 checks the old base, which can return. |
| Drop replies before and after delivery, restore refs, change evidence and count raw calls. Keep the origin-free fixture intact. | tests/managed-plan-request.ts:59 drops only after success. |
| Check joined record changes at constant version. | managed-review-result-git.ts:22 requires an exact record. |

## Not adopted

No live host or SDK fixtures. Use only recorded observations for the paired application boundary. No decision forks.
