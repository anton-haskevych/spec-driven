# Phase 2q · personal preflight

## Findings that change the plan

1. The question carries the only phase-bound orientation fingerprint at runtime/codex/phase-pickup.ts:149–159. Keep the digest privately with the session's orientation evidence. Bind the original selection, actor, plan and real turn even for identical looking proposals.
2. Changing only the predicate misses the actual phase at managed-invocation.ts:120, phase-binding.ts:105 and hooks/managed-feedback.ts:67. Reuse the guarded entry path for an explicit alternative to a suggestion. Resolve that choice afresh and use the resulting phase throughout. Never redirect a reservation.
3. active-capture.ts:133–158 and 382–396 share hashed messages with numbered delivery. Separate capture parsing without changing serialized evidence. Admit a choice only from the adjacent verified plain reply.
4. tests/managed-target-approval.ts:129 treats plain assent as refusal. Replace that control with discussion and add a registered alternative scenario. Check the chosen pack, under-lock reads, unchanged refs on rejection and replay. tests/real-git/tripwire.ts:4–12 excludes these cases. Run them separately with file-only transport.

## Clean Code

| Rule | Verdict | Consequence |
|---|---|---|
| Names | Bites | Distinguish proposal from selected phase at managed-invocation.ts:120. |
| Functions | Fix here | Split native-pickup.ts:140–210 by evidence and dispatch. |
| Comments | Inert | |
| Objects | Bites | Keep messages private at active-capture.ts:83. |
| Errors | Bites | Keep reconcile after a possible claim at phase-dispatch.ts:24. |
| Boundaries | Bites | Test capture through tests/managed-target-approval.ts:95. |
| Tests | Bites | Start at the registered caller above. |
| Classes | Inert | |
| Simple design | Bites | One shared choice policy replaces both literal checks at phase-pickup.ts:127 and native-pickup.ts:162. |

## Clean Architecture

| Rule | Verdict | Consequence |
|---|---|---|
| Dependencies | Bites | Policy uses context/request.ts:30, no host imports. |
| Circles | Bites | Keep native evidence outside the choice function at active-capture.ts:83. |
| Plain values | Bites | Pass text and target, keep the transcript in pickup-authority.ts:62. |
| Humble edges | Bites | Preserve native selection refresh at native-pickup.ts:175. |
| Policy and detail | Bites | Keep sync independent at shared-cycle.ts:81. |
| Cohesion | Bites | Keep capture history independent of choice at active-capture.ts:133. |
| Coupling | Bites | No new dependency from commands to host bindings at managed-pickup-plan.ts:105. |
| Screaming architecture | Inert | |
| Tests outside | Bites | Fake only host and catalog edges per tests/installed-restart-fixture.ts:31. |

## SOLID

| Rule | Verdict | Consequence |
|---|---|---|
| SRP | Bites | Actor chooses, writer verifies at phase-pickup.ts:121. |
| OCP | Bites | Preserve numbered routes at active-capture.ts:133. |
| LSP | Inert | |
| ISP | Bites | Limit new evidence to the adjacent answer at active-capture.ts:95. |
| DIP | Bites | Reuse PhasePickup at phase-pickup.ts:35 for guarded entry. |

## Domain model

| Rule | Verdict | Consequence |
|---|---|---|
| Language | Bites | Use resume and execute as defined in resume.md:89. |
| Value | Bites | A choice is one phase per context/request.ts:30. |
| Invariants | Bites | Preserve readyPlan at managed-pickup-plan.ts:105. |
| Aggregate | Bites | Claim and registration stay with managed-entry.ts:106. |
| Cross aggregate | Inert | |
| Repository | Inert | |
| Factory | Bites | Extend shared-phase-fixture.ts:193 for answer evidence. |
| Policy | Bites | Preserve scope at managed-target.ts:121. |
| Events | Inert | |
| Context | Bites | Do not infer launch from a choice at active-capture.ts:133. |
| Translation | Bites | Native turns stay in pickup-authority.ts:62 and active-capture.ts:169. |
| Wire | Bites | Preserve hashes at active-capture.ts:95. |
| Specification | Inert | |
| Purity | Bites | Test phase selection separately from phase-pickup.ts:121. |

## Amendments

Extract capture evidence before extending the oversized module. Use a shared resume choice function, private orientation evidence and existing managed claim path. Reject a sync, parked phase or uncertain target on a generic choice. Exercise real feedback and direct entry alongside the alternate pick.

## Defaults applied

Only a clear choice may redirect an unbound suggestion within the current spec and checkout. Preserve explicitly pinned destinations. No forks.
