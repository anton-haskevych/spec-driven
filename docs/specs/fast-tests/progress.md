# Fast Tests — Progress

## Success metrics

| Measure | Reference | Goal |
| --- | --- | --- |
| Local `bun run test:fast` | 143.81 s on the Mac | 1.44 s or less, zero real Git |
| CI `bun test` | 5,799.86 s on PR #83 | 58 s or less for the entire suite |
| Local `bun test` | Establish on the implementation base | Report like-for-like speedup and remaining cost separately |
| New unreviewed expensive sites | File-wide exemptions today | Zero growth per locked site, no stale entries |

These are 100× targets rounded for reporting. See [measurement rules](technical.md#2-measurement) and [December evidence](research/2026-12-14-test-costs.md). Keep the same regression protection. A filtered run cannot satisfy a full-suite target.

## Phases

### A · Delivered in PR #48

- [x] Phase 1 — Guard and two speeds → `phases/phase-1-guard-and-two-speeds.md`
- [x] Phase 2 — Contract suite → `phases/phase-2-contract-suite.md`
- [x] Phase 3 — Command tests can take the fakes → `phases/phase-3-command-seam.md`

### B · First delivery, prevention and the smallest high-return fixes

- [ ] Phase 3b — Lock existing costs and generate the cleanup checklist → `phases/phase-3b-test-debt-lock.md`
- [ ] Phase 3c — Retire obsolete tests and protect live behavior → `phases/phase-3c-test-value.md`
- [ ] Phase 3d — Automate proven low-cost substitutions → `phases/phase-3d-batch-fixes.md`

### C · Reduce repeated work and finish the migrations

- [ ] Phase 3e — Start worker tests at the state they need → `phases/phase-3e-worker-fixtures.md`
- [ ] Phase 3f — Simplify repeated production checks → `phases/phase-3f-runtime-checks.md`
- [ ] Phase 3g — Split oversized integration suites by risk → `phases/phase-3g-workflow-coverage.md`
- [ ] Phase 3a — Add only the Git seams surviving tests need → `phases/phase-3a-board-land-and-remote-seams.md`
- [ ] Phase 4 — Claims and board decisions → `phases/phase-4-claims-tests.md`
- [ ] Phase 5 — Record-writing commands → `phases/phase-5-record-write-tests.md`
- [ ] Phase 6 — Record ticks, exports and readers → `phases/phase-6-record-read-tests.md`
- [ ] Phase 7 — Landing, joining and publication → `phases/phase-7-land-and-join-tests.md`
- [ ] Phase 8 — Separate incidental Git from real workspace behavior → `phases/phase-8-state-dir-tests.md`
- [ ] Phase 9 — Verify speed, isolation and lasting coverage → `phases/phase-9-surviving-real-git.md`

Phase 3b is next. Phase 3a retains its original ID for references. Its scope follows the decisions in 3g. Pick among ready phases 4–8 by measured time saved per unit of effort. Each phase owns its remaining cases only.
