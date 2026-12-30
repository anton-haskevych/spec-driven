---
kind: decision
applies-to: [phase 7aa+]
created: 2026-12-30T01:49:56-08:00
---

# An unsent claim stands in one table, and older versions see nothing of it

Versions from before phase 7aa run on the same hub, and each of its tables makes them do something wrong with a claim that origin doesn't have.

- `claims`: their round deletes it and tells everybody that the phase is free.
- `claim_attempts`: their sender forgets it after two minutes.
- `closings`: their sender finds no claim for it and forgets the give-back, so the claim would stay for ever.
- `phase_folders`: their sender takes the session for one that lost its phase and drops its ticks.

So `unsent_claims` keeps all of it, also `given_back`, and `sync/claim-outcome.ts` writes the other tables in the change that settles the claim. `tests/unsent-claims.test.ts` checks that they stay empty until then. Readers ask the view `claims_now`.

**What remains:** an older session can take a phase that somebody here took seconds ago. It asks origin first, so it wins, and the other one is told. A trigger that refuses it was turned down, because those versions crash on such an error after they took their place.
