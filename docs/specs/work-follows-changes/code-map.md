# Code Map — Work Follows Changes

Load-bearing files this spec depends on or introduces. Paths are relative to `skills/spec/tools/`.

## Introduced by this spec

| File | Role | Phase |
|------|------|-------|
| `plan/recorded-evidence.ts` | Keeps every answer of Git and GitHub, and answers a retry from them | 6 |
| `sync/settle.ts` | The job itself, with its ports from outside | 1, 6 |
| `sync/due-rules.ts` | Pure: stamp, due, the next time | 2, 3, 4 |
| `sync/judged-projects.ts` | The store of `judged_projects` | 2 |
| `sync/judged-specs.ts` | The store of `judged_specs` | 3 |
| `sync/settle-ports.ts` | Builds the real ports | 1 |
| `tests/many-merges.ts` | A made-up board with merges, of any size | 1 |

## Existing files touched

| File | Why we care | Ledger |
|------|-------------|--------|
| `sync/keep-current.ts` | Starts the settle, holds its lease, hides its ports in `gitPorts` | |
| `sync/look-soon.ts` | `startLook` starts the process and is the place for the hand-over | |
| `plan/record-seen-prs.ts` | The PR half | |
| `plan/merge-proof.ts` | Evidence from Git, and which merges are owed | |
| `plan/delivery-history.ts` | The rules of proof. Verdicts stay | |
| `plan/git-ancestry.ts`, `core/contains-commit.ts` | Two ways to ask the same question. Only the second knows "unknown" | |
| `sync/live-policy.ts`, `sync/settle-live.ts`, `sync/release-observe.ts` | The release half | |
| `sync/publish-live.ts`, `plan/ops/live.ts` | Writes what is live and finished | |
| `plan/live-rules.ts` | When a release counts. Verdicts stay | |
| `hub/schema.ts` | The new table | |
| `board/load.ts`, `plan/seen-prs.ts` | Every board load repeats the comparison | |
| `crew/release-check.ts` | Turns an unproven merge into advice to clear a wait | |
| `record/write.ts` | The retry that runs a plan again | |
| `plan/board-upkeep.ts`, `plan/published-coverage.ts` | Two more plans that ask Git inside the retry | |
| `tests/simulator/`, `tests/runtime-boundaries.test.ts` | Run with every `verify` | |

## External references

-
