---
kind: gotcha
applies-to: [phase 4+]
created: 2026-12-22T01:22:41-08:00
---

# A lost launch reply leaves a reservation that names no worker

A launch can succeed while the step that saves the worker id fails. The reservation then says "outcome-unknown", there is no launch row, and liveness is "not started yet" for good. Real case on December 21: the babysitter of PR A finished and released its claim, and its reservation stayed.

Settle it by identity, never by time or absence. `crew/lost-reply.ts` finds the Claude job with the same name and folder that was created after the reservation, and only when exactly one matches. A Codex thread is matched by the digest of its first input (`recoverTask`). The old extra test, that HEAD had not moved and nobody held the claim, refused every babysitter that had done its work.
