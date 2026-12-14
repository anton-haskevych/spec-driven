# Phase 3i code council · December 12

Scope covers recovery under competing admissions through the private joined caller and existing background launches. Three independent read-only Codex reviewers challenged the recon, personal preflight, application seams and proposed tests before implementation.

## Verdicts

| Reviewer | Responsibility | Adopted |
|---|---|---|
| Concurrency engineer | Crash safety and races | crew/reservations.ts:76–95 needs an instance fence across refresh. Preserve unchanged rows only through verified transitions. joined-close.ts:31–46 must account for missing siblings during admission. |
| Maintainer | Layering, architecture and maintainability | Keep continuity outside the strictly read crew directory. Reconstruct the original approval in crew-confirmation.ts:104 independently of fresh capacity. Preserve unrelated board holds. |
| Test engineer | Clean code, smells and coverage | Use two recorded roots and both follow-up orders. Match joined-follow.ts:102 by handle. Lose a reply and restart. Retry after lease release and test separate babysitter admission. |

## Decisions

Protect the physical identity on every refresh and record continuity separately for unchanged rows. Require an exact qualified send or verified closure for each prior dispatch. Keep the single-reply trial isolated. A sibling registration needs independent verification. Do not permit arbitrary board history, publication or control merely because a sibling exists. Explicit decisions and all installed gates remain in force. No forks.
