# Fast Tests — Progress

**Next work is [phase 9](in-flight/phase-9.md).** [PR #85](https://github.com/anton-haskevych/spec-driven/pull/85) merged B and C together at `7e600f84`. The phase checks below track delivered implementation. The independent B pre-PR run never finished. [Phase 9](phases/phase-9-surviving-real-git.md) owns outstanding measurement and acceptance, including the missing local full baseline from 3b.

## Success metrics

| Measure | Reference | Goal |
| --- | --- | --- |
| Local `bun run test:fast` | 143.81 s on the Mac | 1.44 s or less, zero real Git |
| CI `bun test` | 5,799.86 s on PR #83 | 58 s or less for the entire suite |
| Local `bun test` | Three incomplete local snapshots | Report like-for-like speedup and remaining cost separately |
| New unreviewed expensive sites | Site lock shipped in #85 | Zero growth per locked site, no stale entries |

These are 100× targets rounded for reporting. See [measurement rules](technical.md#2-measurement) and [December evidence](research/2026-12-14-test-costs.md). Keep the same regression protection. A filtered run cannot satisfy a full-suite target.

## Phases

### A · Delivered in PR #48

- [x] Phase 1 — Guard and two speeds → `phases/phase-1-guard-and-two-speeds.md`
- [x] Phase 2 — Contract suite → `phases/phase-2-contract-suite.md`
- [x] Phase 3 — Command tests can take the fakes → `phases/phase-3-command-seam.md`

### B · Delivered in PR #85

- [x] Phase 3b — Lock existing costs and generate the cleanup checklist → `phases/phase-3b-test-debt-lock.md`
- [x] Phase 3c — Retire obsolete tests and protect live behavior → `phases/phase-3c-test-value.md`
- [x] Phase 3d — Automate proven low-cost substitutions → `phases/phase-3d-batch-fixes.md`

### C · Implementation delivered in PR #85, acceptance open

- [x] Phase 3e — Start worker tests at the state they need → `phases/phase-3e-worker-fixtures.md`
- [x] Phase 3f — Simplify repeated production checks → `phases/phase-3f-runtime-checks.md`
- [x] Phase 3g — Split oversized integration suites by risk → `phases/phase-3g-workflow-coverage.md`
- [x] Phase 3a — Add only the Git seams surviving tests need → `phases/phase-3a-board-land-and-remote-seams.md`
- [x] Phase 4 — Claims and board decisions → `phases/phase-4-claims-tests.md`
- [x] Phase 5 — Record-writing commands → `phases/phase-5-record-write-tests.md`
- [x] Phase 6 — Record ticks, exports and readers → `phases/phase-6-record-read-tests.md`
- [x] Phase 7 — Landing, joining and publication → `phases/phase-7-land-and-join-tests.md`
- [x] Phase 8 — Separate incidental Git from real workspace behavior → `phases/phase-8-state-dir-tests.md`
- [ ] Phase 9 — Verify speed, isolation and lasting coverage → `phases/phase-9-surviving-real-git.md`

The combined #85 snapshot passed 5,061 fast tests in 115.54 s. Hosted `bun test` took 6,462.65 s on the merge and 4,678.58 s at `79dd5cb4` after #86 and #87. See [the separate results](pr-opening.md#group-results). The latter revision changed the test inventory. Re-measure from current main before attributing savings.
