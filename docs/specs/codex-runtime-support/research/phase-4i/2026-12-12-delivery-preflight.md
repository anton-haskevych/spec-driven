# Personal preflight · phase 4i

## Findings that change the plan

1. The phase file lists two leaves. Neither owns the private caller. The four-turn selection in author-review.ts:70 and the ancestor requirement in runtime/planning.ts:97 reject the accepted 4g snapshot. A prior invitation cannot authorize another send.
2. publish/managed-handoff.ts:134–165 builds a snapshot from the merge base. Here the plan was separately published. Its source HEAD and default tip differ. Preserve the two-parent check in review-publication-git.ts:5 by building the single addition on the published plan with publish/commit-onto.ts.
3. The 4h receipt precedes retirement. Verify retirement and original native delivery again. Tests in pilot-workspace.git.test.ts:85 include prohibited hosts and the fast gate excludes Git tests.

## Clean code

| Rule | Verdict | Consequence |
|---|---|---|
| Names | Bites | Keep reviewedAt and publishedAt distinct |
| Functions | Bites | Split planning.ts prep checks before adding policy |
| Comments | Bites | Explain the separate snapshot parent |
| Objects and data | Bites | Keep PreparedPlan immutable |
| Errors | Bites | Return Result and preserve uncertain attempts |
| Boundaries | Bites | Use localRunner and existing socket adapters |
| Tests | Bites | Fail the copied entry before wiring |
| Classes | Inert | |
| Simple design | Bites | Reuse ReviewCheckpoint and committedReview |

## Clean architecture

| Rule | Verdict | Consequence |
|---|---|---|
| Dependency direction | Bites | Keep Git attempt logic independent of native messages |
| Circles | Bites | planning-request composes application operations |
| Boundary data | Bites | Store digest and exact destination |
| Humble object | Bites | Separate receipt comparison from RPC reads |
| Policy and detail | Bites | Inject checkPlanning for the verified publication |
| Cohesion | Bites | Keep reviewer approval separate from author launch |
| Coupling | Bites | Avoid imports back to planning-request |
| Screaming architecture | Bites | Name the publish-review operation |
| Outer tests | Bites | Native clients recorded only |

## SOLID

| Rule | Verdict | Consequence |
|---|---|---|
| SRP | Bites | Author approves handoff, reviewer approves send |
| OCP | Bites | Leave paired host bindings intact |
| LSP | Inert | |
| ISP | Bites | Fresh reader cannot call send |
| DIP | Bites | Reuse Runner and ProbeRpc |

## Domain

| Rule | Verdict | Consequence |
|---|---|---|
| Language | Bites | A committed review still awaits publication |
| Entity and value | Bites | Bind the exact pickup, plan and child SHA |
| Invariants | Bites | Validate scoped addition in committedReview |
| Aggregate | Bites | One attempt per approved findings child |
| Cross aggregate | Bites | Reconcile by exact destination readback |
| Repositories | Inert | |
| Factories | Bites | Reuse setupRoute |
| Services | Bites | Reuse withWorkspaceLease |
| Events | Inert | |
| Contexts | Bites | A file plan never substitutes for a joined plan |
| Translation | Bites | Require source-qualified roots and original history |
| Wire language | Bites | Only accept exact stages |
| Specification | Inert | |
| Pure assertions | Bites | Separate scope equality from Git reads |

## Amendments

1. Split prep checks first. For the published route require a fresh handoff approval after 4g, bind the completed receipt to the reservation and recheck exact author history. Keep the ordinary ancestor guard for local work.
2. Retain the verified panel digest before retirement. Recheck the original delivery, reports, decisions and findings on the reviewer request and fresh read. Separate question, current reply and read-only reconciliation in planning-request.ts. Fence the attempt before transport and verify origin even on success. Reuse the same attempt rule for managed review with joined plan checks.
3. Register end-to-end tests through planningEntryCases. Verify changed evidence, expired approval, dropped response, independent reader, no resend and no second review. Use the existing guarded test convention. Preserve the guard, filters and public holds.

## Defaults applied

Require a fresh review invitation after file publication. Leave both live directions with group J.

## Forks for you

None.
