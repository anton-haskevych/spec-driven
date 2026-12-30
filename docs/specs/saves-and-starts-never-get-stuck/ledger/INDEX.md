# Ledger Index (layout v1)

One row per ledger entry with its `[applies-to]` scope tag.

## Gotchas
- `gotcha-no-answer-is-not-a-no.md` — [phase 2, 5] — No answer stays unknown; a hook's no is final; use ancestry
- `gotcha-leftover-publications-rows.md` — [phase 3, 4, 5, 6, 7] — Old rows would block resolve-docs and lanes for good
- `gotcha-queued-save-is-only-a-difference.md` — [phase 3, 7] — Taking over needs a new documentDelta over both saves
## Principles
## Domain
## Decisions
- `decision-document-commit-has-one-parent.md` — [phase 4+, load-bearing] — One merge base as parent, or merges take code back
- `decision-missing-is-what-a-merge-would-change.md` — [phase 4+] — Ask the merge, not one base; a document put back got lost
- `decision-branch-push-takes-no-turn.md` — [phase 5, 6] — Hooks can run minutes; only documents-only pushes queue up
## Workarounds
