# Phase 3 council on the plan · 2026-12-11

Scope covers the instruction from recon to the first behavioral failure, and whether a test can catch a stale proposal.

- TDD reviewer owned clean code and test quality.
- Workflow architect owned layers and clean architecture.
- Tooling maintainer owned long-term maintenance and code smells.

Three independent read-only reviews of the phase, adjacent recon and preflight, technical §3, execute §§2–6 and skill wiring.

## Verdicts

| Question | TDD | Architecture | Maintenance |
|---|---|---|---|
| What hurts? | Count alone passes with wrong priority | Explorers could own conflicting proposals | Mention in Green could satisfy the test |
| Change? | Assert count, priority and recovery | Keep one candidate and carry the replacement | Scope checks to the actual steps |
| What bites? | Invalid run counted as Red | Passing extraction counted as Red | Exit status mistaken for evidence |

## Adopted

| Change | Why |
|---|---|
| Require all candidate details together after both routes, then check §5 and the Red step before Implement. | The TDD and maintenance reviewers strengthened the original phrase check. See execute.md:76–91,127–135. |
| Have each reviewer challenge the proposal and carry the accepted version in the working plan only. | Both reviews already receive the same note at execute.md:100,107. |
| Replace the disposable count assertion with the TDD reviewer's `expect(summary(rows)).toBe("2 omitted (2 phase) — ledger/INDEX.md")`. Start with a working count and recovery path reporting `2 general`. | All three identified the same false positive. The phase and recovery checks mirror context-rendering.test.ts:89–97. |

## Not adopted, and why

An empty stub or count-only baseline would also fail because the recovery path was missing. Keep the path constant to isolate misclassification.

## Working decomposition

One workflow change in execute.md and skill-wiring.test.ts. First require behavior, location, fixture or setup gap, focused command and expected failing assertion in the shared estimate. Verify independent review, the accepted or replacement assertion in §5 and its failure before implementation in §6. Preserve the task bypass. No extraction is needed.

For the disposable example run the replacement assertion above first after checking discovery and setup separately. Correct the category only after observing the mismatch. Keep the original proposal in the recon note.
