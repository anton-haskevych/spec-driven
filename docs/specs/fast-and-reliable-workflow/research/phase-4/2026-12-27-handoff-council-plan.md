# Phase 4 council on durable handoff (2026-12-27)

Scope covers named publication from local acceptance through claim release and requested launch.
Architecture reviewed ownership, layers and maintenance. Durability reviewed Git, transactions and recovery. Contracts reviewed caller behavior, clean code and tests. Inputs were the phase, technical plan and adjacent recon and preflight notes.

## Verdicts
| Question | Architecture | Durability | Contracts |
| --- | --- | --- | --- |
| Keep the ownership split? | Yes, amend release | Yes, amend capture | Yes, include crew |
| First test? | Inject dispatch runners | Add offline revert | Count actual issues |

## Adopted
- Compare overlapping saves with queued ancestral sources so reverting a pending change still produces a request. Use this for close too (architecture and durability, doc-receipts.ts:44).
- Check leases in both orders, compare closing revisions and cover direct release, continuation after placement and ended workers (architecture and durability, closings.ts:52).
- Resolve persisted conflicts across sessions with the original companions. Restore writer protection on hub recovery (durability, resolve-docs.ts:85 and hub/open.ts:81).
- Use dispatch with injected runners, session and stale evidence without a PR read on main. Test both initial sends and finish (all, dispatch.ts:98,134).
- Check crew eligibility before admission and placed content before issue. Retain explicit host, hold and notes. Use typed start outcomes, count issues and test lost reply with a changed environment (contracts, launch-ports.ts:62 and open-chat.ts:19).

## Not adopted, and why
No outstanding objections. Keep host execution in commands to respect runtime-boundaries.test.ts:160.
