# Rank 12 V personal preflight, December 13

## Findings that change the plan

1. crew/managed-world.ts:34–45 also requires both runtimes. An approved single-source sample must reach selection and recovery. The stable local scope at runtime/codex/crew-registry-read.ts:185–190 is identical on mixed machines.
2. crew/machine-index.ts:102–106 permits only additions. Explicitly retire only the exact disposable member after drain. Loss, drift and failed cleanup must block reuse.
3. tests/crew-registry.test.ts:32–39 checks explicit absence and omission. tests/runtime-boundaries.test.ts:12–24 checks dependencies, not participation. Neither catches an installed missing producer.
4. runtime/codex/crew-status.ts:103–111 checks snapshot equality. Keep external assignments outside the board snapshot.

## Clean Code

| Rule | Verdict | Consequence |
|---|---|---|
| Names, functions, comments | Bites | Separate installation reads from machine mutation at machine-index.ts:89. |
| Data, errors, boundaries | Bites | Return unavailable on changed installer proof at crew-registry.ts:31. |
| Tests, simple design | Bites | Use registered command fixture from recon. |
| Classes | Inert | |

## Clean Architecture

| Rule | Verdict | Consequence |
|---|---|---|
| Dependency, layers, crossing | Bites | Pass verified source data into managed-world.ts:34. |
| Humble object, policy | Bites | Keep installer and daemon details beside crew-registry.ts:24. |
| Cohesion, coupling, naming, tests | Bites | Use machine-accounting.ts:51 for independent jobs. Keep native imports out of crew. |

## SOLID

| Rule | Verdict | Consequence |
|---|---|---|
| SRP | Bites | Installer owns participation, registry owns observation at crew-registry-read.ts:162. |
| OCP, LSP | Bites | Preserve paired verifier and missing-source holds at crew-registry-capacity.ts:149. |
| ISP, DIP | Bites | Produce InstalledMachine through existing ports at crew-registry.ts:12. |

## DDD

| Rule | Verdict | Consequence |
|---|---|---|
| Language, entity, value, invariants | Bites | Worker identity survives mutable membership at crew-registry-read.ts:185. |
| Aggregate, repository, cross-store consistency | Bites | Existing machine then workspace lock at managed-run-capacity.ts:20 wins over eventual slot checks. |
| Factories, policy, context, wire, translation | Bites | Normalize external assignments into CapacityJob at machine-accounting.ts:51 without changing native session rows. |
| Specification, pure assertions | Bites | Preserve validateCapacitySources at worker-authority.ts:51. |
| Events | Inert | |

## Amendments

Produce installed capacity from a pinned installer census with exact baseline, exclusive source, physical common directory, trial generation and independent execution receipts, plus live daemon and actual participant reads. Bind enrollment to selected request, recheck on reuse, propagate participation through registry and board, conditionally restore membership on drain. Add registered refusal, loss, reuse, and cleanup cases. Current registry files have 40, 178 and 206 lines. Separate installer I/O and retirement to preserve 250/50 limits.

## Defaults applied

Use existing machine directory and typed disposable fixtures. No project-only inference, simulated peer, replacement scheduler or automatic recovery of missing state.

## Forks for you

None. Hold the operation if the installer cannot supply evidence.
