# Phase 2l preflight · 2026-12-12

## Findings that change the plan

1. Divergent files never yield a temporary sync pin (commands/managed-pickup.ts:150–158). Use an already held successful execution. Do not expand the temporary publish authorization in runtime/codex/native-pickup.ts:157–166.
2. Checkout side and docs policy differ. publish/resolve-docs-sides.ts:13–28 isolates a docs snapshot for main. publish/resolve-docs.ts:59–67,107–119 can publish and hard reset. Use its snapshot and Git mechanisms off checkout, excluding retry and send.
3. runtime/managed-edit-checks.ts:41–57 accepts an ancestor range. Bind the advertised branch, default, record, local head and source-qualified receipt to exact question text. Prove the original ready turn before accepting a different adjacent reply (runtime/codex/entry-success.ts:123–140).
4. tests/real-git-allowlist.test.ts:32–84 checks Git reachability, not host safety. The preload in tests/writer-readiness.test.ts:160–189 applies to its children only. Use existing Git registration via dedicated sync tests. Keep new runtime imports within the verified asset inventory (runtime/codex/candidate.ts:14–35).

## Clean Code

| Rule | Verdict | Consequence |
|---|---|---|
| Names | Bites | Separate local resolution from published sync at commands/managed-sync.ts:89 |
| Functions | Bites | Split proposal, materialization and compare-and-create. publish/managed-sync.ts:52 |
| Comments | Inert | |
| Objects/data | Bites | Return path and tips as values like core/merge-tree.ts:4 |
| Errors | Bites | House Result wins over exceptions. Unknown state retains work like commands/managed-sync.ts:104 |
| Boundaries | Bites | Git.run captures raw data, core/git.ts:6–19 |
| Tests | Bites | Real two-tip fixture, tests/sync-entry.ts:17 |
| Classes | Inert | |
| Simple design | Bites | Reuse publish/commit-onto.ts:8 scratch index |

## Clean Architecture

| Rule | Verdict | Consequence |
|---|---|---|
| Dependency | Bites | runtime/codex/sync-entry.ts:7 calls commands, then publish |
| Circles | Bites | Git at edge, policy in publish/managed-sync.ts:42, orchestration in commands, translation in runtime |
| Boundary data | Bites | Preserve PickupTarget, commands/managed-pickup-plan.ts:30 |
| Humble object | Bites | Adapter reads originalProof, entry-recovery.ts:21 |
| Detail | Bites | No native reads inside merge policy, core/merge-tree.ts:8 |
| REP, CCP, CRP | Bites | Keep sync work together, separate legacy send commands/resolve-docs.ts:25 |
| ADP, SDP, SAP | Bites | No host import in commands, runtime/managed-edit.ts:38 supplies the stable edit boundary |
| Screaming architecture | Bites | Name local conflict in existing sync modules, commands/managed-sync.ts:152 |
| Outer tests | Bites | Git-only runner around tests/managed-entry.ts:57 |

## SOLID

| Rule | Verdict | Consequence |
|---|---|---|
| SRP | Bites | Session approves, local Git retains, separate publisher sends. publish/resolve-docs.ts:70 |
| OCP | Bites | Next host supplies observations to shared policy, technical.md:55–67 |
| LSP | Inert | |
| ISP | Bites | Only needed turn callbacks from phase-pickup.ts:31–41 |
| DIP | Bites | Reuse EditDeps, runtime/managed-edit.ts:24 |

## DDD

| Rule | Verdict | Consequence |
|---|---|---|
| Language | Bites | Local never implies published, commands/managed-sync.ts:104 |
| Entity/value | Bites | Receipt identity and immutable proposal, entry-success.ts:15 |
| Invariants | Bites | Held actor under lease, runtime/managed-edit.ts:40 |
| Aggregate | Bites | Create one local resolution ref only. publish/resolve-docs.ts:70 keeps send separate |
| Cross-aggregate | Bites | Reobserve origin, no distributed atomicity claim. technical.md:161–165 |
| Repository | Inert | |
| Factories | Bites | tests/managed-entry.ts:34,57 |
| Services/policies | Bites | Share clean checkout at publish/managed-sync.ts:16 |
| Events | Inert | |
| Context/kernel | Bites | No claim/board mutation in resolution, runtime/managed-edit.ts:57–84 |
| Translation | Bites | previousTurn at entry-success.ts:123 |
| Wire | Inert | |
| Specification | Inert | |
| Pure assertions | Bites | Validate proposed text before Git. publish/resolve-docs.ts:135–147 |

## Amendments

1. Private resolveSyncEntry in runtime/codex/sync-entry.ts (133 lines) verifies originalProof, previousTurn, caller, current selection, stage and independent answer through supplied observations. Use withManagedEdit and exact tip checks in commands/managed-sync.ts (163 lines). No changes to selection or dispatch.
2. In publish/managed-sync.ts (63 lines), reuse syncCheckout and mergeTreeOutcome. Require one genuine conflicting regular Markdown path under this spec, clean checkout, approved full text, no deletion, markers or independent edits. For main use docs-only buildSnapshot. For branch use feature first and refuse incoming history outside scope. Materialize off checkout with commitOnto and verify exact contents. Store with create-only local Git ref and head verification. No reset, release, automatic send or cleanup.
3. Read back local work in commands/resolve-docs.ts (56 lines) independently of initiating session. Distinguish working edits, committed paths and retained local resolution. Preserve unknown outcomes. First Red as in recon, then assert full local proof through injected entry. Audit every effect before tests.

## Defaults applied

One file per approval. A local resolution is a separate recoverable Git commit. No update of checked-out branches. Future publication belongs to group P.

## Forks for you

None.
