# Phase 2u · Code council on the plan (2026-12-12)

Scope — one explicit question and one verified decision through the private dispatcher.
Three independent Codex seats reviewed the adjacent recon and personal preflight notes and source. No delegated implementation.

- Domain architect owned layering and clean architecture across native adapters, board and crew.
- Recovery engineer owned maintainability, interrupted writes and current receipt state.
- Interaction and test specialist owned clean code, smells and false positives in evidence.

## Verdicts

| Risk | Architect | Recovery | Interaction |
|---|---|---|---|
| Prior request | Keep opening distinct from selector | Pin landed versions | Check both native views |
| Replay | Preserve worker identity | Compare and swap exact original turn | Differentiate stale turn from identical words |
| First red | Remove intervening list | Assert sends, child and attribution | Exercise adjacent reply |

## Adopted

| Amendment | Reason |
|---|---|
| Start exactQuestion at a full park, verify the child, reply immediately and check replay. Separately exercise fresh ID and version after interruption. | All seats saw the list at question-coordination.ts:77 hide the adjacent reply. |
| Acquire original turn inside board-invocation.ts:70–88 and advance only on exact readback. Preserve uncertain attempts. | Recovery and architecture identified the closure checking its own expected state. |
| Keep the opening text for both history views at board-decision.ts:116–123 and a private fingerprint for the respondent. Reject delimiter collisions. | All seats identified the previous-message mismatch. |
| Cover native attention, unavailable history, stale proposal, repeated words and lost opening as well as lost answer. Preserve registered actor checks. | Interaction and recovery requested observable failure cases. |

## Not adopted

None. No product forks. Implement as one coupled caller and receipt change. Leave installed and live acceptance pending.
