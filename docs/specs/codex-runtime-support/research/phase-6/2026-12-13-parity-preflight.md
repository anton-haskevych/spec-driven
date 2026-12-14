# Phase 6 · Owner preflight · 2026-12-13

## Findings that change the plan

1. The existing metadata workflow already collects Bun tests and checks versions (.github/workflows/plugin-metadata.yml:10–23). Keep CI untouched. The real first failure is at codex.ts:20–27 on a partial package. Use the copied CLI, then test missing and empty assets independently of signature drift.
2. workflow-parity.test.ts:46–97 permits the loss of every CP1 phase. Pin the additional owners, cover cross-mode rows, and join a readable private proof table to the registered scenarios. Source inspection alone cannot certify effects.
3. runtime-boundaries.test.ts:24–47 misses computed identity keys and resolver calls. Keep the runtime-only scanner's contract (real-git/scan.test.ts:25–32). Check adapter regressions at the dedicated boundary.
4. In board-command-fixture.ts:85–105 a fabricated reply could hide behind repeated observations. Measure distinct native selections and requested reply access alongside actor and exact effects. Keep real decisions separate.

## Clean Code

| Rule | Verdict | Consequence |
|---|---|---|
| Names | Bites | Distinguish selection, transport attempt and accepted change in board-command-fixture.ts. |
| Functions | Bites | Extract the Markdown table reader before growing workflow-parity.test.ts. |
| Comments | Bites | Explain dynamic recovery in candidate.ts only where needed. |
| Objects and data | Bites | Keep inventory rows plain data. |
| Errors | Bites | Preserve candidate.ts Result and existing refusal text. |
| Boundaries | Bites | Exercise cli in codex-recovery-assets.test.ts. |
| Tests | Bites | Red missing brief first. Include negative controls. |
| Classes | Inert | |
| Simple design | Bites | Reuse Bun.markdown and existing test registrations. |

## Clean Architecture

| Rule | Verdict | Consequence |
|---|---|---|
| Dependency | Bites | Only tests consume the matrix. |
| Circles | Bites | candidate.ts owns package completeness, tests own inventory. |
| Crossing | Bites | board-command-fixture.ts supplies observations only. |
| Humble object | Bites | Reuse cli and inspectCandidate. |
| Policy and detail | Bites | Keep Git calls in existing suites. |
| Cohesion | Bites | Localize parser and parity checks under tests. |
| Coupling | Bites | No new imports from native adapters into shared policy. |
| Screaming architecture | Bites | Keep runtime-boundaries.test.ts as the dependency gate. |
| Outer tests | Bites | Reuse copied entry and runCoordinationRequest. |

## SOLID

| Rule | Verdict | Consequence |
|---|---|---|
| SRP | Bites | Separate release evidence from caller assertions. |
| OCP | Bites | New instructions must join candidate.ts and pass removal checks. |
| LSP | Inert | |
| ISP | Bites | Keep board readers intact. |
| DIP | Bites | Reuse boardCommands external reader injection. |

## Domain modeling

| Rule | Verdict | Consequence |
|---|---|---|
| Language | Bites | planning-parity.ts distinguishes revisions and decisions. |
| Entities | Bites | Compare board actor ref and original turn. |
| Invariants | Bites | Existing caller owns authorization and deduplication. |
| Aggregate | Inert | |
| Cross-aggregate | Inert | |
| Repositories | Inert | |
| Factories | Bites | Reuse boardCommands and createTree. |
| Services | Inert | |
| Events | Inert | |
| Context | Bites | Keep runtime types in adapters. |
| Translation | Inert | |
| Wire | Inert | |
| Specification | Bites | Use live workflow inventory for expected entries. |
| Assertions | Bites | Verify interaction counts alongside record effects. |

## Amendments

1. Use the existing candidate inventory and disposable CLI. Reject missing support, blank instructions and manifest route drift without changing fingerprint semantics.
2. Check ownership, cross-mode inventory, registration and private evidence with portable tests. Retain actual caller assertions. Match registration to source and preserved pass receipts. Add scoped real board caller checks for extra replies, absent decisions and duplicate effects.
3. Test computed boundary regressions. Separate installed, adoption, compatibility and public holds in the inventory and handoff.

## Defaults applied

Keep the evidence inventory in the spec and run the existing local gates in one scoped handoff.

## Forks for you

None. Installed trials and release are held.
