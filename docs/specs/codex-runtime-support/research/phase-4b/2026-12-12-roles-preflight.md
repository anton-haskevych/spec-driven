# Phase 4b preflight · 2026-12-12

## Findings that change the plan

1. The seven roles and two skills already exist. runtime/codex/personas.ts:6–24 relies on core/frontmatter.ts:36–40 which converts dates. Require real instruction text at the TOML boundary. Keep the inventory and review order.
2. review-assignment.ts:40–47 checks a successor exists without excluding normalized author and idle descendants. reviewer-receipts.ts:42–68 excludes them later. Share the identity predicate at the earlier boundary without changing managed authority or wire format.
3. tests/author-review-cycle.ts:100–258 already checks partial results but exercises eviction only under command delivery. tests/author-review-cycle-host.ts:54–85 uses an unfiltered observer separately from RPC. Split the oversized test before extension. Feed a recording double and ensure a genuinely absent loaded child.
4. tests/real-git-allowlist.test.ts:65–75 ignores fixtures and tests/real-git/tripwire.ts:5 excludes Git tests. Neither checks host discovery. Recover the historical QA assertions in process, with existing isolated Git and injected native reads. No live QA script. Use the audited fast tier and a separate exact Git case.

## Clean Code

| Rule | Verdict | Concrete consequence |
|---|---|---|
| Names | Bites | Keep missing and idle distinct as in review-entry-native.ts:44–66. |
| Functions | Violated, fix here | Split reviewCases at author-review-cycle.ts:100 before extending it. |
| Comments | Inert | |
| Objects and data | Bites | Keep cycleHost:104–131 as a typed recorder. |
| Errors | Bites | Preserve personaBindings:38–46 gap versus refusal. House errors as values wins over blanket exceptions. |
| Boundaries | Bites | Check the parsed TOML value at personas.ts:17–19. |
| Tests | Bites | First challenge date coercion at core/frontmatter.ts:36–40. |
| Classes | Inert | |
| Simple design | Bites | Keep REVIEWERS and PERSONAS at personas.ts:6–7 authoritative. |

## Clean Architecture

| Rule | Verdict | Concrete consequence |
|---|---|---|
| Dependency rule | Bites | No native reader import for review-assignment.ts:40. |
| Circles | Bites | personas.ts:9 stays at the filesystem boundary. Tests own simulated observations. |
| Plain values | Bites | Use Pickup at pickup-state.ts:17–29. |
| Humble object | Bites | cycleHost:55–86 owns session replies. |
| Policy and detail | Bites | Leave occupation in pickup.ts:45–100. |
| Component cohesion | Bites | Keep override evidence together beside tests/author-review-cycle.ts:169. |
| Coupling | Bites | Avoid a receipt-to-delivery cycle via reviewer-receipts-native.ts:12–14. |
| Screaming architecture | Inert | |
| Outermost tests | Bites | Use existing registration pilot-workspace.git.test.ts:79. |

## SOLID

| Rule | Verdict | Concrete consequence |
|---|---|---|
| SRP | Bites | Project authors choose instructions in personas.ts:9. Reviewer ownership stays with reviewer-receipts.ts:42. |
| OCP | Bites | Next specialist comes from REVIEWERS, personas.ts:6. |
| LSP | Bites | Keep cycleHost:55–86 RPC status consistent with the observer. |
| ISP | Bites | Pass the narrow selection already at review-assignment.ts:18. |
| DIP | Bites | Use catalog and session doubles in author-review-cycle-host.ts:32–42,85. |

## DDD

| Rule | Verdict | Concrete consequence |
|---|---|---|
| Language | Bites | Use sent and timeout as in author-review-assignments.ts:12–16. |
| Entity and value | Bites | reviewerKey at review-evidence.ts:7 normalizes UUIDs only. |
| Invariants | Bites | Check a distinct successor before assignmentCommand:40. |
| Aggregate boundary | Bites | Preserve the pickup at pickup-state.ts:36 on any gap. |
| Cross-aggregate consistency | Inert | |
| Repository | Inert | |
| Factories | Bites | Use panelFixture at codex-reviewer-receipts-fixture.ts:20. |
| Services and policies | Bites | Leave retry eligibility in review-entry.ts:173–185. |
| Events | Bites | Recheck exact owner activity at review-delivery.ts:22–38. |
| Bounded context | Bites | No managed binding changes at managed-review-binding.ts:26–37. |
| Anti-corruption layer | Bites | Reject nontext native instructions at personas.ts:17. |
| Published language | Bites | Preserve assignmentOutput at review-assignment.ts:50. |
| Specification | Inert | |
| Pure assertions | Bites | Test normalized collisions without RPC at review-assignment.ts:40. |

## Amendments

1. Separate a green fixture split from the behavioral delta. Keep the registered case, old assertions and callback contract for both fixture consumers. New functions under 50 lines, up to four parameters. No change to shared registration.
2. Add strict TOML and normalized successor regressions. Reuse reviewerKey and a narrow shared predicate without introducing reverse dependencies. Test seven role overrides and explicit recon/preflight availability. Keep occupancy tests on the injected pickup path.
3. Exercise exact project text, pickup pin, late and interrupted results, absent history and unchanged earlier evidence with a recording fixture. Simulate command evidence without executing it. Keep simultaneous delivery and publication outside this phase.

## Defaults applied

Use the private author fixture for the recovered assertions instead of the historical standalone driver. Keep existing live routes intact. Shared ledger candidate for the serialized owner is the observer versus RPC distinction in finding 3.

## Forks for you

None.
