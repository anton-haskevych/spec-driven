---
needs: [3c]
pr: B
---

# Phase 3d — Automate proven low-cost substitutions

**Goal:** Turn the best measured experiments into narrow, repeatable improvements and close the first milestone.

**Outcome:** The first delivery improves both the guard and representative tests. Broad rewrites could mask package changes or state leakage.

**Files to touch:**
- `tests/writer-relocation.test.ts`, `tests/packaged-entry-fixture.ts` and the narrower fixture users identified in 3c
- `tests/real-git/scan.ts`, `tests/real-git/scan.test.ts` and `tests/runtime-boundaries.test.ts`
- `tests/crew-packaged-git.ts`, `tests/crew-joined-socket.ts`, `tests/codex-recovery-assets.test.ts`, `tests/crew-launch.git.test.ts` and `tests/crew-fake-deps.ts`

## Implementation guidance

Recheck the [pilot results](../research/2026-12-14-test-costs.md) on the implementation base. First shrink the package inputs used by relocation decisions. Use typed evidence or a minimal fixture. Preserve real byte, alias, symlink, lease, rollback and replacement behavior. Then resolve common import targets once per immutable scan and use set lookup. Keep transitive imports, cycles, correct loaders, shebangs and type-only exclusions.

Preview ast-grep transformations on one uniform shape. Exclude tests that deliberately change the package, origin, caller or process. Prove a small batch against a broken implementation before widening it. Leave full worker lifecycle setup for 3e.

## Deliverables

- [ ] Verify relocation still catches a changed owner or lost lease on the last observation. Retain a distinct real installation test for changed package bytes.
- [ ] Prove a forbidden indirect import still fails both before and after optimizing the scan. Time both variants.
- [ ] Replace the two eight-second fixture waits with controlled deadline progression. Catch a single incorrectly shared deadline and keep real launch and lost-response coverage. Fold only redundant CLI missing-asset permutations.
- [ ] Migrate the incidental crew-launch directory cases with existing fake dependencies. Confirm a broken hold argument still fails. Batch proven package and directory substitutions and publish the excluded patterns in the checklist.
- [ ] Run the B pre-PR checks in [PR readiness](../pr-opening.md). Compare like-for-like times, surviving coverage and guard cost. Report the remaining distance to each target.

## Phase-local notes

The measured pilots are evidence for prioritization. They do not authorize global mocks, production shortcuts or marking a phase complete.

Follow the [batch checks](../technical.md#6-batch-checks). Paths above start at `skills/spec/tools/` unless marked as repo paths.
