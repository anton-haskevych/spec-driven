---
created: 2026-11-13T15:05:10-08:00
updated: 2026-12-14T20:04:38-08:00
status: draft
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

**Next: phase 3b.** Phases 1–3 shipped in PR #48. Keep their contracts and tripwire. Deliver the lock, value review and measured substitutions in 3b–3d first. The [progress index](progress.md) and phase dependencies define execution order. Phase 3a follows 3g.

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
| `in-flight/` | Ephemeral pending state, one file per phase (on-demand) |
| `research/` | [December evidence](research/2026-12-14-test-costs.md) and November prep snapshots |
| `reviews/` | November seam review, predating this replan |

## Relationship to code

This spec is a *design document*, not a live mirror. Ground truth:
- `skills/spec/tools/tests/` — the suite, its fakes (`fake-ref.ts`, `fake-record.ts`) and real-git helpers (`git-repo.ts`, `joined-repo.ts`)
- `skills/spec/principles.md` §13 — tests at the right grain
- `docs/specs/_playbook/` — settings and gates for this repo
