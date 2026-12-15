# Fast tests · Local handoff, December 14, 2026

**The fast gate passed in 98.83 s. The 1.44 s target remains open.** All three local full suites were running at handoff. Both groups still need pre-PR and hosted results.

## Local measurements

One `bun run test:fast` per snapshot on macOS arm64 with Bun 1.4.4 and frozen installs. Each passed with zero failures, zero skips and the Git tripwire armed. B and C ran on the working trees before the listed commits. Other workloads overlapped, so the 34.94 s reduction from the measured base is an observation.

| Snapshot | Wall time | Cases | Files | Assertions | Cold scan | `bun check` |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| Base `c0d69da8` | 133.77 s | 4,946 | 583 | 23,036 | Not installed | 2,127 files clean |
| B through `10f9799` | 123.66 s | 4,966 | 587 | 23,133 | 2.991 s | 2,132 files clean |
| C through `8070d42` | 98.83 s | 5,052 | 606 | 23,412 | 2.583 s | 2,150 files clean |

All 46 changed fast files passed individually at `8070d42` and together in shuffled order (405 cases, seed 1214). The allowlist self-test is conditional under plain `bun test`. Its separate armed run passed all seven cases.

## Group B

- **3b** capped expensive operations per site. A hidden Git launch behind an unchanged test failed the tripwire.
- **3c** retired an unused two-confirmation trial. Old receipts still prevent relaunch. The [PR #83 failure](2026-12-14-test-costs.md#what-the-councils-found-and-the-source-confirmed) was consistent with reconciling before the second receiver recorded proof. The case now checks unchanged reservations before proof and exactly two starts after proof. Removing recovery reproduced the pending receiver. The original log cannot identify the precise failed check.
- **3d** reduced relocation inputs and repeated import resolution. Median relocation time fell from 15.71 s to 0.22 s across three runs per version. Controlled time caught a shared deadline defect. Real acknowledged and lost-response launches remain.

## Group C

| Phase | Change and surviving protection |
| --- | --- |
| 3e | Seed pending and delivered workers for refusals. Keep real dispatch, lost replies, restart and archive confirmation. |
| 3f | Pair Git path reads within each observation. Published status used 65 Git processes instead of 71 and still rejected a checkout swap. |
| 3g | Seed published state for fresh receivers. Keep full sender, separate host and SDK receivers, interrupted publication and lease checks. |
| 3a | Existing record ports and strict runners sufficed. Keep main and checkout contents independent. |
| 4 | Filter typed board inputs. Keep real cross-worktree claims, wrong-actor refusal and takeover rollback. |
| 5–6 | Fake record decisions and retry delays. Keep two-machine ticks, offline replay, mirror refresh and competing writes. Five retry suites fell from 1.71 s to 0.17 s median across three runs per version. |
| 7 | Forward the configured deployment runner. Keep real publication and lease races. Both versions caught shortened retries and a truncated join. |
| 8 | Use temporary state for PR waits and crew decisions. Keep linked checkout visibility and applied pruning. Real-Git files fell from 75 to 73. The last helper import exception is gone. |
| 9 | Use smaller packages of real bytes for review and capture. Retain full-package mutation, redirected path and missing asset checks. The frozen 2.51.0 fixture is unchanged. |

## Slowest fast files

Each column ranks its own ten files by the sum of printed case durations, in seconds. Names omit `.test.ts`. These sums exclude some setup and discovery. For C, printed times accounted for 91.10 s. Bun omitted durations for 222 cases. The remaining 7.73 s includes the cold scan.

| Rank | Base | B | C |
| ---: | --- | --- | --- |
| 1 | `writer-relocation` 11.83 | `managed-review-assignment` 7.28 | `codex-recovery-assets` 4.51 |
| 2 | `managed-review-assignment` 7.71 | `managed-review-command` 5.22 | `owned-worker-archive` 4.13 |
| 3 | `claude-active-capture` 5.14 | `claude-active-capture` 4.71 | `codex-candidate` 4.13 |
| 4 | `codex-recovery-assets` 5.10 | `codex-recovery-assets` 4.55 | `managed-review-assignment` 3.89 |
| 5 | `managed-review-command` 4.96 | `managed-review-result` 4.53 | `claude-review-witness` 3.65 |
| 6 | `managed-review-result` 4.84 | `owned-worker-archive` 4.21 | `writer-forwarding` 3.21 |
| 7 | `codex-candidate` 4.57 | `codex-candidate` 4.08 | `installed-selection` 2.88 |
| 8 | `owned-worker-archive` 3.94 | `claude-review-witness` 3.63 | `writer-readiness` 2.81 |
| 9 | `claude-review-witness` 3.82 | `installed-selection` 3.57 | `owned-worker-control` 2.74 |
| 10 | `crew-delivery-archive` 3.44 | `crew-delivery-archive` 3.35 | `writer-host` 2.53 |

## Resume verification

1. Collect unfiltered `bun test` results on `c0d69da8`, `10f9799` and `8070d42` from the isolated checkouts. Record exit status, times, counts, failures and slowest files in [Group results](../pr-opening.md#group-results). The runs overlapped.
2. Follow the [project gates](../../_playbook/gates.md) and reuse the checklist outside the plugin. The fast check compares current code with the working lock. CI also caps it against the event target. The B scanner counted 2,308 occurrences in 1,874 keys. The final scanner additionally resolves scoped aliases and test helpers. The untouched base rescans at 2,360 occurrences. C has 2,273 in 1,839 keys, down 87, plus 402 advisory findings. Dynamic calls and tables still need review.
3. Profile package inspection and worker archive setup next. The cold scan alone exceeds the fast target. Verify the 58 s CI goal with the unfiltered `bun test` step of [Plugin metadata](../../../../.github/workflows/plugin-metadata.yml), job `spec-tools`. Record step and total runner time. The [historical run](2026-12-14-test-costs.md#source-and-scope) failed after 5,799.86 s of tests.
