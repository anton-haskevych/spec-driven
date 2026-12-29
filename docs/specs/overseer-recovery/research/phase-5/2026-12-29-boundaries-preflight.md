# Findings that change the plan

Phase 3 already split preferredGroups and newTasks (history.ts:6–7, ops/add.ts:2). Bun 1.5 with import/no-cycle found no production cycle. The remaining source dependency is avoidable even without a cycle. The per-edit port is absent (scripts/contributor-checks.ts:29). The 249-line runtime-boundaries.test.ts:105 skips entire impure roots. Extract graph helpers before extending it. The ast-grep CLI was unavailable, so inspection used export and import searches and the project scanner.

## Clean architecture, SOLID and domain ownership

Source documents own source identity. Keep validation and allocation with document rules, separate from scheduling and phase edits. Preserve existing callers and small capabilities. Entries compose workflows. Domain rules must stay free of adapters through helpers. Use native Bun restrictions for direct edges and existing transitive tests for runtime reachability. Keep dev dependencies out of customer code.

## Amendments

1. Move SPEC_APP and prove confirmation no longer loads creation. Enable and test cycles using the actual config.
2. Map responsibilities and limit workflow internals, infrastructure and capabilities at existing seams. Replace file exemptions with exact, counted violations and remove healed ones.
3. Batch eligible paths in one bounded lint call before contributor hints. Replay registered hosts on clean and mixed edits.
4. Exercise outcome and async rules and always include architecture alongside the simulator, retaining smoke fallback and testing the final union.

## Defaults applied

Preserve the existing three-second timeout, diagnostic bounds and runtime-only hints. Use focused fixtures for policy and the normal gate for type-aware checks.

## Forks

None.
