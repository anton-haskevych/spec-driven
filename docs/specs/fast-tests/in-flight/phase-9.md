# Fast tests · Phase 9 handoff

**Session ended** 2026-12-15, Pacific time
**Active phase** 9 · Verify speed, isolation and lasting coverage

## Where things stand

[PR #85](https://github.com/anton-haskevych/spec-driven/pull/85) merged at `7e600f84`. The [hosted checks](../pr-opening.md#group-results) passed, including the original two-row recovery case and the three earlier timeout cases. The speed goals remain open. The combined fast suite took 115.54 s against 1.44 s. CI on `79dd5cb4` took 4,678.58 s against 58 s. There is no completed local full baseline or final local full result. The earlier runs overlapped and stopped before Bun printed totals.

Use a clean checkout from current main. The previous crew ran independently because the 2.91.0 entry refused the session and this spec was file-backed. It created no shared claims. The stale `feat/fast-tests` tree predates the replan. The old integration branch has already been squash-merged. Leave unrelated checkout edits alone.

## Pick up from here

1. Confirm the current revision and [project gates](../../_playbook/gates.md). Start from [the latest measured run](https://github.com/anton-haskevych/spec-driven/actions/runs/49514885518/job/152438824953). Recheck the ranking if the source changed. The largest file took 1,448 s on its own. Avoid another set of overlapping full suites.
2. Start with `skills/spec/tools/tests/context-stored-runtime.git.test.ts` and the two same-host successor cases. The consecutive case took 58.62 s and the unnoted second-phase case 60.10 s. Trace `installed-file-proof-cases.ts` into `installed-later-phase.ts`. Keep one full sender. Before sharing setup, compare both trees, receipts, session history and claim release. Retain the distinct sync and start decisions and prove a missing approval still fails. Measure each case separately.
3. For fast feedback, measure the scanner cold and warm, then the slowest remaining review and worker tests. After one green fast run, `bun scripts/test-feedback.ts` gives agents a focused check. Exit 2 means coverage remains incomplete. Always run the normal gates. The [local measurements](../research/2026-12-14-local-handoff.md) separate the fast suite from focused checks.
4. Check the [phase 9 deliverables](../phases/phase-9-surviving-real-git.md). Run one unfiltered local suite at a time on matched revisions. Preserve Git races, genuine process restarts, same-version package changes and recovery after uncertain writes. Record failures and counts even if time improves. Keep the phase open on a shortfall.

## Measured starting point

Seconds between GitHub log group markers on `79dd5cb4`, rounded. These are whole-file costs and include setup. They are not estimates of removable work.

| File under `skills/spec/tools/tests/` | Seconds |
| --- | ---: |
| `context-stored-runtime.git.test.ts` | 1,448.36 |
| `claims-live.git.test.ts` | 656.24 |
| `crew-launch.git.test.ts` | 534.04 |
| `pilot-workspace.git.test.ts` | 341.58 |
| `join-command.git.test.ts` | 332.05 |
| `record-tick.git.test.ts` | 234.60 |
| `spec-field-commands.git.test.ts` | 189.99 |
| `record-plan-changes.git.test.ts` | 183.02 |
| `codex-packaged-entry.git.test.ts` | 152.63 |
| `publish-merge-back.git.test.ts` | 85.79 |

At this revision the trusted lock has 2,165 occurrences across 1,754 keys, with 392 advisory signals. Keep checklist decisions separate from that lock. The previous machine-local evidence is in the sibling `evidence` directory of the independent clone under `~/.codex/worktrees/fast-tests-01a277eb/`. Preserve `test-debt.md` and its notes before regenerating against the current base. The old timing input is historical. The archived HTML snapshot has stale running indicators. The linked CI jobs are authoritative for hosted completion.
