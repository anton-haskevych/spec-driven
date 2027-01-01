---
kind: decision
applies-to: [phase 3, load-bearing]
created: 2026-12-31T19:33:03-08:00
---

# The proof on the phase takes late ticks, and readers ask no Git

A commit in the PR's head was carried, however late somebody ticked it. So `mergeProofs` credits by the commit alone. Without a proof, readers go by the exact end of the PR.

Turned down: the day of the merge alone (misses work of the same day), and the commit asked in every reader. The second needs Git in about twelve places and may not fetch, so two computers would answer differently. On one project's board all 3 phases that were ticked after the exact end had been carried by their PR.

Callers that pass evidence keep their strict answer. `crew continue` needs it to find work that was ticked in time and never reached the shared PR.
