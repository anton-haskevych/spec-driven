# Test cost and coverage audit · 2026-12-14

## Decision

Anton asked to put this question first.

> What is the business or codebase value of this test? Does it even need to exist at all?

Keep the implemented phases of fast-tests. Establish the rules, shrinking lock and generated checklist first. Remove tests that protect no distinct outcome, then prioritize demonstrated savings per unit of effort. Measure local and CI independently. The request covers the spec. The experiments below were run in disposable copies. They do not represent shipped changes.

## Source and scope

[PR #83 job](https://github.com/anton-haskevych/spec-driven/actions/runs/49443408317/job/152198282244?pr=83) at `bab572e1` used Bun 1.4.4. Its source tree matches merged `46627986`. The November 443s run predates the new runtime workloads. The December audit used the merged code for the design, even where an older planning checkout lacks the referenced tests. Re-scan the actual implementation base.

The CI test step took 5,799.86s for 6,423 cases across 658 files. 6,421 passed, one failed and one skipped. The tripwire self-check runs separately in the fast tier. The job failed before type checking. Group durations span each file's log markers. A further 21.6s fell between groups. The 75 Git files used 5,710.89s (98.5%). The 583 other groups alone used 67.37s. Git file time includes setup, process work and verification. Even if all 42 files originally marked for migration took zero time, about 743s would remain.

| CI file under `skills/spec/tools/tests/` | Time | First question |
| --- | ---: | --- |
| `context-stored-runtime.git.test.ts` | 26m 44s | Which staged handoff decisions belong to the ordinary route? |
| `crew-launch.git.test.ts` | 11m 38s | Does the test actually deliver the selected rows? |
| `claims-live.git.test.ts` | 11m 31s | Which of 18 native pickup variants need a new process? |
| `crew-tick.git.test.ts` | 11m 06s | What is uniquely protected by the packaged trial? |
| `join-command.git.test.ts` | 5m 53s | Which cases require separate Git actors? |
| `pilot-workspace.git.test.ts` | 5m 40s | Which decisions need multiple independent clones? |
| `record-tick.git.test.ts` | 4m 06s | Where must a real lease or uncertain push be retained? |
| `spec-field-commands.git.test.ts` | 3m 21s | Which fields share recovery behavior? |
| `record-plan-changes.git.test.ts` | 3m 14s | Which edits exercise distinct history or actor guarantees? |
| `codex-packaged-entry.git.test.ts` | 2m 50s | Which cases prove actual packaging or process restart? |

Four files account for 63.1% of CI time and ten for 89.0%. These are whole-file costs. Do not add estimates from overlapping cases to these totals.

## What the councils found and the source confirmed

- The [real two-row case](https://github.com/anton-haskevych/spec-driven/blob/46627986/skills/spec/tools/tests/selected-launch-cases.ts#L74-L105) failed after 75.70s. The first receiver was working and the second was pending after a simulated lost second reply. The log does not identify which condition failed. Preserve the original reservations, eventual progress and no duplicate dispatch. Investigate the fixture ordering and the checks in `runtime/codex/interactive-controller-run.ts` before changing a deadline.
- [Numbered pair](https://github.com/anton-haskevych/spec-driven/blob/46627986/skills/spec/tools/tests/numbered-menu-cases.ts#L205-L264) passed in 41.62s. It requires two exact replies then asserts zero dispatch. Only test callers of `numberedApproval` and `inspectNumberedPair` were found. The existing [delivery plan](https://github.com/anton-haskevych/spec-driven/blob/46627986/docs/specs/codex-runtime-support/phases/phase-3p-deliver-selected-launches.md) identifies this gap. Check persisted receipt readers before deletion.
- Four successor-phase cases used 244.18s. `tests/installed-file-proof.ts` selects staged handoff while `runtime/codex/managed-request.ts` defaults to complete. Preserve the user decision, state and recovery differences across hosts. Do not infer equivalence from the shared setup.
- The 79.92s packaged two-phase trial explicitly selects `--trial-crew`. The ordinary serial and parallel cases together cost 8.41s and cover less. Preserve restart, both verified closes and published results before consolidating. The 21.72s acknowledged alias case separately injects two eight-second waits.
- The three thread-drift cases used 59.54s. Keep the occupied-workspace refusal and interrupted publication. A cheaper directory predicate alone cannot prove the caller respects it.

## Local evidence

The local fast run passed 4,946 cases in 143.81s with a separate trace running on the Mac. A repeat took 133.46s. The 34 files reaching inspection or copy helpers used 80.50s, other crew or worker files used 40.93s, and two structural guards used 2.44s. These are non-overlapping file groups. Only 255 cases exceeded 100ms. Removing those would still leave 36.70s of case work and 5.53s outside reported timings. A separate no-match discovery probe took 603ms. At that discovery cost, 1.44s would leave about 0.17ms per case for 4,946 cases.

A separate instrumented fast run passed in 134.99s. It measured 1,115 package inspections totaling 66.27s and 42 package-copy helper calls totaling 1.26s. A full local run was not measured.

| One instrumented case | Elapsed | Direct Git calls | Git active | Package checks | Inspection active | Either active |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Main cross-host claim | 321.13s | 15,967 | 227.28s | 1,092 | 76.80s | 304.04s |
| Launch after unload | 338.47s | 18,630 | 253.33s | 1,025 | 66.48s | 319.78s |
| Packaged two-phase crew | 483.24s | 27,485 | 384.41s | 894 | 60.43s | 439.74s |

The trace wrapped direct Bun child launches and package inspection in isolated sources including packaged children. The last column merges overlapping intervals. Each full inspection covered 1,084 files. Launch after unload included 2,009 repetitions of the four-command origin pattern. Host CLIs were fixture doubles and the Git remote was local. These figures do not predict production latency.

## Isolated comparisons

| Experiment | Median wall time | Defect caught by both versions |
| --- | ---: | --- |
| Ten writer relocation cases, 68 assertions, three runs per version | 12.12s → 197ms | Final independent observation removed, losing detection of changed owner or lease |
| Eight crew launch cases, 23 assertions, five runs per version | 2.27s → 177ms | Broken hold argument |
| Import scanner and runtime boundary checks, four runs per version | 1.66s → 291ms | Forbidden native import |

The first probe supplied one real workflow file in place of a complete package in an isolated process. It did not prove whole-package identity. The second used a temporary tree and existing fake dependencies. The third reused canonical paths within one scan and checked set membership. Reproduce the comparison before scaling a change.

## Guard draft

An external prototype scanned 1,093 TypeScript files, including live helpers and fixtures, excluding the frozen 2.51.0 snapshot. It found 653 occurrences under 649 distinct locked keys plus 157 advisory signals in 262 files. One parser gap was an imported indexed type in `tests/crew-joined-refill-git.ts`. The draft comparison passed 17 examples and retained checked notes in a regeneration trial. The full scan cost about four seconds. These draft counts calibrate [phase 3b](../phases/phase-3b-test-debt-lock.md). They are neither approved exceptions nor coverage targets.
