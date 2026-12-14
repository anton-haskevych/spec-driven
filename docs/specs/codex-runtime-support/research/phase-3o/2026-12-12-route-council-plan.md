# Phase 3o code council, December 12

Scope — private review routing from the local plan to the first verified receiver turn, including loss and replay.

- Architecture maintainer (architecture) owned layers, clean architecture and long-term compatibility across callers.
- Distributed systems reviewer (recovery) owned state transitions, authorization and failure recovery.
- Contract reviewer (contracts) owned clean code, fixture quality and regression blind spots.

Three independent Codex reviewers read the phase, adjacent recon and preflight and current sources before implementation. Read-only opinions.

## Verdicts

| Question | Architecture | Recovery | Contracts |
|---|---|---|---|
| What hurts? | Reopening the port loses guards | A disappearing reservation can take the creation branch | The recorder counts only accepted calls |
| What changes? | Inject delivery on the wrapped connection | Fence reconciliation and normalize identities | Capture raw attempts and simulate disconnect |
| Biggest risk | A wrong reply appears lost | Recovery overrules a contradiction | A believable history masks the wrong acknowledgment |
| First test | Require naming and empty root too | Include contradictory reply | Verify exact native payload at the socket |

## Adopted

| Amendment | Evidence and reason |
|---|---|
| Explicit private kind and existing connection | interactive-request.ts:233 assumes every tagged port is prep. author-review.ts:101–124 and planning-review-receiver.ts:79–101 both wrap native dispatch. |
| Check current authorization and empty root at send, including cancellation | interactive-terminal.ts:41–47 can time out while approval is pending. interactive-port.ts:109 names the root before the final reread. Reject known aliases before naming. |
| Persist contradictions and verify the original binding on recovery | interactive-port.ts:138–142 erases wrong-thread evidence. pickup.ts:35–36 can select newPickup if the receipt disappeared. Keep the original turn unconfirmed until observed. |
| Red on canonical skill, then assert raw attempts, empty named history, inherited options and disconnect | tests/author-review-cycle-host.ts:54–66 records accepted requests only. Exercise success and conflicting replies separately from the interrupted full panel. |

## Not adopted, and why

No change to delegate input. reviewer-receipts-native.ts:63 covers a different actor. Keep legacy text-only review outside the new route. No scope forks.
