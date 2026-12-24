---
kind: decision
applies-to: [phase 1, 4, 4a, 5, load-bearing]
created: 2026-12-23T18:25:08-08:00
---

# A cloud worker's row and its claim carry the same id, or its phase is freed while it runs

`Worker.session` is `cloud-<first 8 of the worker id>` from admission on, and the claim, the branch and what people see use it too.
Claude's own session id lives in `cloud.session`, only for messages and the link. `arrived` writes there and never over `session`.

`releaseEndedClaims` links claims to workers by that one id. With two different ids it finds no row, takes the claim for a local Claude session that is gone, and gives the phase away on the next tick (checked with the real rules, 2.102.0).

The simulator could not see it: it skips a claim whose session it doesn't know. So it uses the crew's own release rule first.
