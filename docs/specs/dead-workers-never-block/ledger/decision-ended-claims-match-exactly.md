---
kind: decision
applies-to: [phase 4+]
created: 2026-12-22T00:54:29-08:00
---

# An ended worker's claim is released by exact match, without its receipt

`releaseEndedClaim` in `crew/claim-recovery.ts` replaced `releaseStoppedClaim`. One rule covers an execute claim, a babysitter's claim and a claim taken offline: same session, folder and branch here, and the same session, folder and time on origin. The origin delete is leased to that commit.

The receipt could not do this. An offline claim has none, a babysitter never had one, and its "pending" form held HEAD, so a commit between two tries locked the claim for good. The receipt stays for resuming a worker.
