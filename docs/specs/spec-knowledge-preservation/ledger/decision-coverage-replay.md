---
kind: decision
applies-to: [phase 1, 4]
created: 2026-12-29T23:56:15-08:00
superseded-by: decision-no-guard-on-plan-edits.md
---

# Protect the coverage that a saved operation promises

Evaluate the final candidate for each spec after moves, skips and renumbering. Preserve every declared result covered at the current tip and every result the reviewed edit newly covered. Leave unrelated old gaps repairable.

Two independent drops can each look safe until combined. A concurrent completion can also skip the only task edit that would add a new result. A difference between missing sets at replay alone misses the second case. Keep the necessary IDs with the operation, without reading a checkout during send. Use existing conflict recovery and the original request identity.

See [the cases and callers](../technical.md#requested-results) and [review findings 1–5](../reviews/2026-12-29-preserving-decisions.md#findings).

Retired phases count too, because only finished tasks stay in them. A colleague finishing the last labelled task must never make a waiting revision impossible.
