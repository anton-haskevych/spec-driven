# Ledger Index (layout v1)

One row per lesson with its applicable scope. Follow the spec skill's entry format.

## Gotchas

- `gotcha-unsent-root.md` — [phase 1, 3, 4, 5] — A saved Codex thread can have no assigned turn
- `gotcha-machine-enrollment.md` — [phase 1, 3, 5] — An empty crew needs recoverable machine enrollment

## Principles

- `principle-attempt-identity.md` — [phase 3, 4, 5] — Match offers to the exact start or resume
- `principle-handled-facts.md` — [phase 2, 4, 5, 6] — Acknowledge only facts the scheduler used

## Domain

## Decisions

- `decision-admission-fence.md` — [phase 3, 4, 5, 6] — Fence old starts without blocking release

- `decision-run-witness.md` — [phase 1, 4, 5] — Reject an older writer restoring the same run text

- `decision-delegated-pass.md` — [phase 1, 4, 5] — Run each scheduling pass under its own writer lease

## Workarounds
