---
kind: decision
applies-to: [phase 2+, load-bearing]
created: 2026-12-21T19:22:45-08:00
---

# Everything holds unless its worker is ended

One rule covers reservations, claims and launch rows: each holds unless `livenessOf` says ended. No special cases per host or record.

This narrows two earlier decisions, both approved by Anton for this spec: `codex-runtime-support/ledger/decision-execution-capacity.md` (blocked workers keep their slot) and `overseer-delivery/ledger/decision-ordinary-admission.md` (an old row still holds a lane, a blocked job with no process stays charged). Add a line to each entry in the phase that changes it.

Evidence from December 21: 5 of 5 blocked Claude jobs and 18 of 18 finished ones had no process, the one running job had one. Those jobs were older than an hour. A job that just finished still has an idle process, see `gotcha-claude-keeps-an-idle-process-for-an-hour.md`.
