# Faster execution context — Progress

## Success metrics

- Every required omission has an actionable source. A clipped instruction never counts as complete.
- Direct execution and a confirmed resume reach the same required context for the same target. Unchanged complete inputs need no repeat read.
- Recon gives reviewers a test they can challenge. Count only a failure of the intended assertion as the first relevant failure.
- Compare repeated reads, elapsed time and rework using the [measurement plan](pr-opening.md). No time saving has been established yet.

## Phases

- [x] Phase 1 — Show what the context pack actually contains → `phases/phase-1-coverage.md`
- [x] Phase 2 — Load outstanding context in one batch → `phases/phase-2-shared-loading.md`
- [x] Phase 3 — Identify the first failing test during recon → `phases/phase-3-first-test.md`
