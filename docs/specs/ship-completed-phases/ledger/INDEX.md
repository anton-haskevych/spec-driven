# Ledger Index (layout v1)

One row per lesson that applies to later work. Use the scope tags defined in the spec skill.

## Gotchas
- `gotcha-delayed-completions.md` — [phase 1, 3, 4] — Recheck moved tasks
- `gotcha-spec-layout-is-not-the-board-layout.md` — [phase 1, 3, 4] — Gate one spec, never the board
- `gotcha-overseer-checkout-falls-behind.md` — [phase 1, 4] — Sync main before a plan revision
- `gotcha-an-equal-head-is-another-pr.md` — [phase 3+] — Match a PR by branch or number, never by commit
- `gotcha-whose-commit-is-it.md` — [phase 3+] — Closed task, saved push, finished lane, else ask
- `gotcha-a-waiting-change-can-hold-its-own-release.md` — [phase 4+] — A tick that waits must not block `crew continue`
- `docs/specs/_ledger/gotcha-crew-fixtures-must-catch-claude-in-both-runners.md` — [general] — A crew fixture answers claude in both runners
- `docs/specs/_ledger/gotcha-changes-requested-outlives-the-fix.md` — [general] — A review counts for its commit only

## Principles
- `principle-ask-the-phase-not-the-group.md` — [phase 3+, load-bearing] — Proof on the phase says what shipped
- `principle-every-hold-has-a-way-out.md` — [phase 3+, load-bearing] — A refusal during a release needs a way out
- `principle-protect-publication.md` — [phase 2+] — Check each writer

## Domain

## Decisions
- `decision-fit-the-hub.md` — [phase 2+, load-bearing] — Facts on the board, plain rules, no new local state
- `decision-release-on-the-spec-document.md` — [phase 2+, load-bearing] — The request is the hold and outlives the merge
- `decision-the-next-branch-knows-what-shipped.md` — [phase 3a+, load-bearing] — After a squash it starts at a join commit; no lane is reset
- `decision-the-seal-never-moves.md` — [phase 4a, load-bearing] — The worker's saved pushes extend the seal
- `decision-release-evidence.md` — [phase 1+] — Credit exact merged work
- `decision-merge-proof-on-the-phase.md` — [phase 1, 2, 3] — Proof outlives the PR document
- `decision-reading-the-plan.md` — [phase 1, 4] — Changed phases wait for a printed code

## Workarounds
