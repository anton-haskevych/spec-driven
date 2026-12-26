---
needs: []
pr: E
work: code
code: true
---

# Phase 10 — Distinguish an interrupted takeover from a fresh claim retry

**Goal:** The crew simulator follows the real claim and placement decisions when another worker arrives during a delayed takeover.

**Outcome:** A fresh request can recover a claim it owns. An interrupted request cannot evict a replacement using an outdated observation. The simulator still rejects duplicate workers and missing handovers.

**Files to touch:**
- Only the affected fixtures and regression tests in `skills/spec/tools/tests/simulator/`

## Implementation guidance

The randomized crew check after #177 reported two sessions working on one phase. Reproduce case 288 of seed `448840156` and the reduced trace below. Compare the simulator with `commands/take-claim.ts`, `commands/crew/phase-places.ts` and the actual decisions on an isolated fake remote.

Check the interval between acquiring a claim and setting the worker row. The delayed operation must respect its original reservation. A fresh retry must check current ownership and current worker identity. Distinguish a replacement with its own claim from a reservation that has yet to acquire one. Check recovery after death, loss of the claim, a changed worker, repeated retries and stale callbacks. Preserve edits, ownership and the existing safety checks. Do not hide a competing worker by renaming sessions or weakening assertions.

Run both original properties with their reported seeds, including `503005978` on the carrying simulator. Keep the test workload, seeds, timeouts and production behavior unchanged. Use the normal project gate. The separate #174 silence issue remains out of scope.

```json
[[{"what":"own session","crew":"crew-alpha"},{"what":"session","which":0,"does":"claims"},{"what":"whole tick","crew":"crew-alpha"},{"what":"take away","crew":"crew-alpha"},{"what":"go on","which":0,"luck":"good"},{"what":"session","which":0,"does":"dies"},{"what":"session","which":0,"does":"leaves edits"},{"what":"whole tick","crew":"crew-alpha"},{"what":"by hand","which":0}]]
```

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
