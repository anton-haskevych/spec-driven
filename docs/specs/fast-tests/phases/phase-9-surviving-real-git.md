---
needs: [4, 5, 6, 7, 8]
pr: C
---

# Phase 9 — Verify speed, isolation and lasting coverage

**Goal:** Close the remaining cost gap and prove that normal local and CI workflows retain their protection.

**Outcome:** The final report separates demonstrated speed from estimates and explains every expensive boundary still needed.

**Files to touch:**
- `tests/git-repo.ts`, `tests/real-git/`, remaining real adapter and subprocess tests, including pilot-workspace, record-mirror, page-process, codex-packaged-entry and runtime-legacy-readers
- Repo paths `docs/specs/fast-tests/pr-opening.md` and the generated checklist from 3b

## Current state

[Resume here](../in-flight/phase-9.md). PR #85 shipped smaller review packages, the affected-test helper and recovery fixture fixes. The [hosted runs](../pr-opening.md#group-results) passed. Comparable local full timings, remaining cost review and both speed targets are open.

## Implementation guidance

Re-rank survivors. Remove redundant setup before sharing anything. Use a per-file or per-describe repository only when restoration is demonstrated. Isolate origin, refs, config, worktrees, claims, locks, pending jobs and working files. Never reuse mutable state across files. Keep dedicated repos where independence is the behavior. Preserve frozen `fixtures/runtime-2.51.0/**` bytes.

Use [the measurement protocol](../technical.md#2-measurement). Capture setup and teardown, runner-seconds, failure counts, the slowest ten files, local fast, local full and CI full results. Revisit the next measured cause if either target is missed. No credit for moving work outside the clock.

## Deliverables

- [ ] Review the remaining high-cost cases and sweep low-cost duplicates. Give each retained expensive site a unique failure and owner. Remove stale exemptions and validate lock growth and checklist regeneration.
- [ ] Run changed cases alone, together and in a different order. Demonstrate real clone isolation, contention, publication recovery, package mutation and worker restart coverage. Verify the tripwire, contracts and normal entry points.
- [ ] Record comparable local full results. Verify local fast at or below 1.44 s with coverage intact. Record the pre-PR full run and the exact hosted check that will verify the 58 s target. Leave a missed local target open.
- [ ] Complete the [pre-PR checks](../pr-opening.md) with actual evidence including clean types, test results and the two-row failure outcome. Keep final hosted acceptance separate from PR opening.

## Phase-local notes

Where the final CI result exists only after opening a PR, use a pre-PR measurement for readiness and record the hosted result before marking final acceptance. Do not require a future hosted run to open its own PR.

Follow the [batch checks](../technical.md#6-batch-checks). Paths above start at `skills/spec/tools/` unless marked as repo paths.
