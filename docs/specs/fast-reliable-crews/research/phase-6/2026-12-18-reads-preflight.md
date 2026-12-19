# Phase 6 preflight, 2026-12-18

## Findings that change the plan

1. tests/managed-status.test.ts:60 injects the read. Exercise the real runner at tests/claims-live.git.test.ts:60–65,129–162 for both failure and call counts. Retain the ordinary board checks at tests/board-inputs.git.test.ts:213–242.
2. runtime/codex/pickup-state.ts:132–136 currently prioritizes failed lock removal even when the operation throws. Keep that error precedence in the Bun lint cleanup. Verify the helper patch against the current checkout.
3. workspaces/changes.ts:66–72 returns partial success when ahead is unknown. Reuse complete counts only. claims/held.ts:15–17 must preserve worktrees on listing failure.
4. A literal glob on a case-insensitive volume can match the wrong name. Require actual spelling and the ordering in core/spec-folders.ts:22–32. Keep unusual inputs on exact inventory filtering.
5. tests/real-git/fast-tier.ts:16–32 checks for Git outside the child. Prove a swallowed Git failure still fails the native gate and cleanup survives a failed run. No automatic increase to tests/real-git/debt-lock.ts:46–57.

## Clean Code

| Rule | Verdict | Consequence |
|---|---|---|
| Names | Bites | Name the published purpose at commands/managed-status.ts:123 |
| Functions | Bites | Bound the read choice at board/load.ts:139 |
| Comments | Bites | Explain case behavior in core/spec-folders.ts:63 only if unobvious |
| Objects and data | Bites | Pass SpecFolder values to graph/nodes.ts:51 |
| Errors | Bites | Respect Result at board/load.ts:159 |
| Boundaries | Bites | Probe BOM and Unicode at core/run.ts:71 |
| Tests | Bites | Use the observed call in tests/claims-live.git.test.ts:148 |
| Classes | Inert | |
| Simple design | Bites | Share parseJson at record/document.ts:7 |

## Clean Architecture

| Rule | Verdict | Consequence |
|---|---|---|
| Dependency rule | Bites | No imports from tests into runtime/codex/candidate.ts:53 |
| Circles | Bites | Keep GitHub I/O in board/load.ts:142 |
| Data crossing | Bites | Pass listing results to claims/held.ts:15 |
| Humble object | Bites | Reuse core/run.ts:16 runner port |
| Policy and detail | Bites | Only commands/managed-status.ts:123 knows the use |
| REP, CCP, CRP | Bites | Keep version checking beside the scripts/version.py replacement |
| ADP, SDP, SAP | Bites | Use leaf core/json.ts:2 in record/document.ts:7 |
| Screaming architecture | Inert | |
| Tests outside | Bites | Keep measurement in disposable fixtures per tests/git-repo.ts |

## SOLID

| Rule | Verdict | Consequence |
|---|---|---|
| SRP | Bites | Session refresh belongs to board/local-work.ts:9 |
| OCP | Bites | Default readers at runtime/codex/managed.ts:177 keep PRs |
| LSP | Bites | Keep decoded outputs and timeout in core/run.ts:70 |
| ISP | Bites | Avoid expanding all reader requirements at runtime/codex/managed.ts:50 |
| DIP | Bites | Inject counts using tests/claims-live.git.test.ts:44 |

## Domain design

| Rule | Verdict | Consequence |
|---|---|---|
| Language | Bites | Published remains online at commands/managed-status.ts:123 |
| Entity and value | Bites | Checkout path identifies work at board/local-work.ts:12 |
| Invariant owner | Bites | Preserve checkoutPaths validation at core/git.ts:63 |
| Aggregate, cross-aggregate, repositories | Inert | |
| Factories | Bites | Extend tests/board-local-work.git.test.ts:11 |
| Services, events | Inert | |
| Context and shared kernel | Bites | Keep shared graph ordering at graph/nodes.ts:53 |
| Adapter and wire | Bites | Preserve tool result handling at sessions/transcript.ts:34 |
| Specification | Inert | |
| Pure functions | Bites | Separate parseLastTurn at sessions/transcript.ts:28 from disk reads |

## Amendments

Use the actual caller for redundant reads. Keep test setup paths fixed. Split fixture helpers before growing oversized tests or instrument disposable copies. Compare equivalent fixtures on Bun 1.5.0 after the separate migration. Preserve byte checks and handling of failed observations.

## Defaults applied

Limit reuse to one refresh. Use a published-status request at the read boundary. Pass existing inventories into graph construction. Measure command counts and elapsed time separately.

## Forks for you

None.
