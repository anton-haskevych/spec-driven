---
created: 2026-11-13T15:05:10-08:00
updated: 2026-12-15T20:40:46-08:00
status: active
area: [tools, tests]
domain: [spec-workflow]
scope: [improvement, refactor]
related:
  - codex-runtime-support: ordinary and trial workflows share the launch, ownership and recovery paths measured in December
  - live-board: its phases added most of the real-git command tests; it also edits record/ref.ts, fake-record.ts, read-plans.ts and phase-writer.ts
  - spec-loop-automation: edits tests/git-repo.ts
  - pr-babysit: edits core/land-on-main.ts, a possible phase 3a dependency
  - oversee-crew-spec: shares the land-on-main caller and crew lifecycle tests
---

# Fast Tests Spec

**Resume [phase 9](in-flight/phase-9.md).** PR #48 shipped phases 1–3. [PR #85](https://github.com/anton-haskevych/spec-driven/pull/85) shipped the remaining implementation through phase 8 and the first phase 9 improvements. CI passed. Both speed targets and comparable local full-suite measurements remain open. Read [progress](progress.md) and [verification](pr-opening.md) before selecting the next batch.

Start every cleanup batch by identifying a user-visible failure and checking for existing coverage. Apply the [decision table](design.md#start-with-the-failure). Only retained cases need faster setup. Preserve both hosts and the normal workflow.

## Files

| File | Purpose |
|------|---------|
| `seed.md` | Origin record: spun off from live-board phase 10a |
| `product-brief.md` | Business intent from prep |
| `design.md` | Value review, batch priority and delivery milestones |
| `technical.md` | Site-level lock, agent checklist, measurements, existing seams and validation |
| `progress.md` | Thin index of phases (checkboxes + pointers) |
| `pr-opening.md` | PR-readiness gate — spec state + pre-PR checks (not a phase) |
| `code-map.md` | Load-bearing files inventory |
| `phases/` | Per-phase detail — one entry per phase |
| `ledger/INDEX.md` | Forward-propagating learnings — scan here first |
| `in-flight/` | [Current handoff and first measurement](in-flight/phase-9.md) |
| `research/` | [December evidence](research/2026-12-14-test-costs.md) and November prep snapshots |
| `reviews/` | November seam review, predating this replan |

## Relationship to code

This spec is a *design document*, not a live mirror. Ground truth:
- `skills/spec/tools/tests/` — the suite, its fakes (`fake-ref.ts`, `fake-record.ts`) and real-git helpers (`git-repo.ts`, `joined-repo.ts`)
- `skills/spec/principles.md` §13 — tests at the right grain
- `docs/specs/_playbook/` — settings and gates for this repo
