---
date: 2026-12-27
lens: craft
slug: crew
brief: product-brief.md
---

# Crew decisions and test fixtures

Source of record at `cf829a8fa`. See [the verified caller map](2026-12-27-wave-1-recovery.md). Paths start at `skills/spec/tools/` unless marked otherwise.

## Verified

- `crew/rules/release-step.ts:41–49` distinguishes waiting from asking. `crew/release-step-lines.ts:4–25` turns a decision into a line. `crew/rules/worker-need.ts:10–27` and `crew/tick-step.ts:7–18` use the same convention. A line for the overseer can require engineering work without involving the person.
- `commands/crew/continue.ts:70–71` has three outcomes. `commands/crew/ship-crew.ts:26–30` exposes only text. `commands/crew/advance-release.ts:110–118` assumes success for any additional outcome besides held and nothing left. A new top-level outcome risks a false success there.
- In `skills/spec/oversee-crew.md:96–103,129–132` the action table handles worker failures. `skills/spec/references/crew/one-spec.md:67–73,85–92` handles continuation. `tests/workflow-parity.test.ts:75–93` checks alias routing. A resumed chat can lose hooks, per the project lesson `gotcha-claude-drops-skill-hooks-when-a-chat-is-reopened`.

## Reuse

| Concern | Exemplar and cost |
| --- | --- |
| Publication reason | Keep the narrow check beside `crew/worker-progress.ts:14–23`. Preserve text for other callers. `close/board.ts:26–50` includes indirect card links. `plan/send-first.ts:7–19` alone does not. `tests/close-board.test.ts:14–30` already protects attribution. |
| Shared delivery | `plan/ops/continue-branch.ts:13–46` and `tests/release-credit.test.ts:181–229` handle unfinished groups, skipped releases and late work. The identical lane calculation at `commands/crew/continue.ts:134,160` can stay local. Do not extract another planner, a general retry service or storage. Keep remote checks out of the ordinary selection loop. |
| Delayed completion | `tests/release-contents.git.test.ts:239–266,278–300` exercises the real continuation caller and a retained lane. Lines 336–354 already cover an accepted push with a lost reply. `tests/release-hold.git.test.ts:237–277` covers a release waiting on itself, a different case. |
| Controlled delivery | `tests/release-crew.ts:95–130,165–181` offers foreground and background passes, waits and simulated hosts. Its command wrapper flushes after each call. Use the raw caller with those dependencies for the pending interval. `tests/release-requested.git.test.ts:43–48` shows sender control. `tests/fake-record.ts:94–117` sends immediately on letLeave. A fake that always flushes hides the incident. |
| Earlier signal | `tests/release-schedule.test.ts:63–75` separates unproven work from a merge awaiting recording. `tests/crew-overview.test.ts:214` protects ownership at entry. Extend the smallest caller that observes the new result. `tests/crew-one-spec-wiring.test.ts:11–54` alone cannot prove recovery. |

Use the existing file families above. No new entry file, permanent fixture family or production export is implied. The ledger lessons `gotcha-crew-fixtures-must-catch-claude-in-both-runners` and `gotcha-a-real-crew-test-also-runs-its-coordinator` require isolated runners and an explicit choice of foreground or coordinator.

## Still open

Decide how much of the wait belongs to the existing foreground command and what the overseer does on its next turn. Preserve the difference between an operation awaiting publication and one with an unknown outcome. Avoid promising progress for a phase that depends on an unpublished plan. A real conversation completing without a second prompt still needs separate evidence.
