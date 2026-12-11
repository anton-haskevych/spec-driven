# Phase 4 persona council on the plan · 2026-12-11

Scope covers native CLI invocation, permission checks and shared orientation.

- Runtime architect owns layering and clean architecture at the host boundary.
- Adversarial test engineer owns failure cases and test smells.
- CLI maintainer owns long-term maintainability and clean code.

Three concurrent read-only reviewers saw the phase entry, adjacent recon and preflight notes and cited code.

## Verdicts

| Question | Architect | Test engineer | Maintainer |
|---|---|---|---|
| What hurts? | Confusing authority with pack selection | Writes via read modes | Literal argument placeholders |
| What changes? | Bind the loaded file to this package | Check refusals before observation | Share pack transitions and alias inventory |
| What bites? | Context overrides | Managed advice inside doctor | Completed phase falls through to another |

## Adopted

| Change | Reason |
|---|---|
| Use the command registry for required alias paths and keep direct requests | Exact filenames in another package cannot prove the root (architect, maintainer) |
| Carry the initiating mode separately and make confirmation explicit | runtime/codex/entry.ts:46,157 also uses resume for private checks (all three) |
| Assert zero native reads for contradictory requests and exercise joined warnings | tests/codex-packaged-entry.git.test.ts:48 and doctor/joined.ts:25 expose the boundary (test engineer) |
| Show the selected phase even when absent from ready | context/packs.ts:42 chooses another ready phase otherwise (maintainer) |

## Not adopted, and why

No incompatible recommendations. User approval remains a conversation decision. A command flag can record that decision but cannot authenticate it.
