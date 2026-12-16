# Code Map — Fast Tests

Load-bearing files this spec depends on or introduces. Only list files a new agent
needs to know exist to navigate the code — not every file that's touched.

## Phase 9 entry points

- [Current handoff](in-flight/phase-9.md) and [measured results](pr-opening.md#group-results).
- `scripts/test-feedback.ts` and `skills/spec/tools/tests/real-git/feedback.ts` select affected fast tests. `scripts/test-debt-review.ts` regenerates the worklist. `debt-check.ts`, `debt-scan.ts` and `test-debt.lock.json` in the same test directory enforce the site inventory.
- `skills/spec/tools/tests/context-stored-runtime.git.test.ts` registers the largest remaining group. Follow `installed-file-proof-cases.ts` and `installed-later-phase.ts` for successor setup.

## Introduced by this spec

| File | Role | Phase |
|------|------|-------|
| `skills/spec/tools/tests/real-git-allowlist.test.ts`, `tests/real-git/` | Guard (`allowlist.ts` data, `scan.ts` import closure, `repo-builds.ts` ast-grep scan); `tripwire.ts` + `tripwire/git` + `fast-tier.ts` behind `bun run test:fast` | 1 |
| `docs/specs/_playbook/gates.md` | `per-commit` and `pre-pr` gates for this repo | 1 |
| `skills/spec/tools/tests/*-contract.ts`, `fake-remote.ts`, `fake-record.test.ts` | Record, read and remote port contracts: real side in `record-ref.git.test.ts` / `claims-remote.git.test.ts`, fake side in `fake-record.test.ts` | 2 |
| `skills/spec/tools/core/git-seams.ts` | `GitSeams` bundle, `seamsOf`, `recordPortsOf` | 3, 3a |
| `skills/spec/tools/tests/command-deps.ts` | `fakeCheckout()` (`gitStub` + fake record seams) and deps builders `phaseDeps`/`joinDeps`/`recordDeps`/`fieldWriteDeps` (default `notARepoRunner`, empty env); extend only for a surviving 3a caller | 1, 3 |

## Existing files touched

| File | Why we care | Ledger |
|------|-------------|--------|
| `skills/spec/tools/board/load.ts`, `mainline/load.ts` | Board load runs fetch, archive and worktree scan; trace before extending BoardRunners | `decision-git-seams-bundle.md` |
| `skills/spec/tools/plan/record-send.ts`, `plan/read-plans.ts` | `recordWorld` and the read helpers (`readPlansWith`: through a command's seams); ports without branch | `decision-git-seams-bundle.md` |
| `skills/spec/tools/core/land-on-main.ts` and its callers | `land` candidate in 3a, also touched by pr-babysit | `decision-git-seams-bundle.md` |
| `skills/spec/tools/tests/fake-ref.ts`, `fake-record.ts`, `stub-runner.ts` | Fakes, `notARepoRunner` (phase 1) and `gitStub`; live-board edits `fake-record.ts` | `gotcha-fast-tier-git-leaks-through-production-defaults.md` |
| `skills/spec/tools/hooks/spec-file-check.ts` | `hookResponse` takes a runner (phase 1) | — |
| `skills/spec/tools/tests/git-repo.ts`, `joined-repo.ts` | Real-git helpers; spec-loop-automation edits `git-repo.ts` | — |

## December work by owner

Use paths relative to `skills/spec/tools/`. The rows below identify starting points in merged `46627986`. They do not mark implementation complete.

| Phase | Starting point | What to follow |
| --- | --- | --- |
| 3b | `tests/real-git/{scan,repo-builds,allowlist,fast-tier}.ts`, `tests/real-git-allowlist.test.ts` | Site accounting, runtime tripwire, generated queue and existing CI checks |
| 3c | `tests/numbered-menu-cases.ts`, `tests/selected-launch-cases.ts`, `runtime/codex/interactive-controller-run.ts` | Test-only approval, ordinary selection, evidence and receiver progress |
| 3d | `tests/writer-relocation.test.ts`, `tests/runtime-boundaries.test.ts`, `tests/crew-packaged-git.ts` | Package substitution, path reuse and deadline isolation |
| 3e | `tests/owned-worker-fixture.ts`, `tests/crew-worker-lifecycle-fixture.ts`, `tests/crew-delivery-archive-fixture.ts` | State setup, dispatch and refusal effects |
| 3f | `claims/managed-store.ts`, `runtime/writer-contract.ts`, `runtime/codex/{writer-pair,writer-project,candidate}.ts` | Origin identity, installation bytes, ownership and independent rechecks |
| 3g | `codex.ts`, `tests/crew-ordinary-git.ts`, `tests/crew-packaged-cycle.ts`, `tests/native-pickup.ts` | Ordinary versus trial routes and real recovery |
| 3a, 4–9 | `core/git-seams.ts`, `tests/command-deps.ts`, `tests/crew-fake-deps.ts` and the contracts above | Remaining command and workspace dependencies, independent Git boundaries |

## External references

- [Measured costs, coverage gaps and pilot limits](research/2026-12-14-test-costs.md)
- [Fast crew dependency guidance](../_ledger/gotcha-fast-crew-tests-use-crew-fake-deps.md)
