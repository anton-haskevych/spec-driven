# PR Opening — Workflow context

## Spec state

Use five separate PRs to main, one release each. Use per-group delivery on `feat/workflow-context-pr-<group>`. A named crew must retain separate releases if used. The default combined final PR would bundle the changes and block the merge waits.

| PR | Start when | Owns |
|---|---|---|
| A | Ready alongside B | Tools, topic links and nested checks |
| B | Ready alongside A | Sender rules, role-specific briefs and independent handoff |
| C | B merged, A finished shared edits | Openings and transitions for all twelve guides |
| D | A and C merged | Conditional guides, including layout and PR decisions |
| E | D merged | Automatic delivery and combined candidate evidence |

Refresh each group against main before landing, including the version declarations and shared guide edits. Use the board for current state. The check in task 4.2 exercises a worker brief on the branch. It needs no live merge.

## Pre-PR checks

- [x] gate: pre-pr

Group A passed `bun run verify` on 2.108.3 with 172 tests in 27 files. Group B passed on 2.108.4 at `c16e5b9a` with 199 tests in 31 files. See [phase 2 evidence](technical.md#phase-2-measurements-and-evidence) for the independent review run. Each later group runs the gate for its own candidate.

Group C passed `bun run verify` on 2.110.6 at `7b401762` after incorporating PR #164, with 190 tests in 27 files. See [phase 3 evidence](technical.md#phase-3-measurements-and-evidence) for guide and transition coverage.

Group D passed `bun run verify` on 2.110.7 at `064e33cd` with 240 tests in 33 files. See [phase 4 evidence](technical.md#phase-4-measurements-and-evidence) for instruction sizes, crew recovery and PR decisions.

Group E passed `bun run verify` on 2.110.8 at `5fb9d7f9` with 220 tests in 29 files. See [phase 5 evidence](technical.md#phase-5-measurements-and-evidence) for the Claude interpolation and live Codex review.
