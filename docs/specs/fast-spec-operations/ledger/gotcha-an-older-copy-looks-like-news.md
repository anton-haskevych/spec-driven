---
kind: gotcha
applies-to: [phase 6+, load-bearing]
created: 2026-12-23T01:44:08-08:00
---

# An older copy differs from a newer view, and that looks like news

A crew's tick reads the remote itself, the wait reads the hub. When the last round is older than the tick, the two differ and the wait would wake the overseer for nothing. So the tick saves when it had read everything (`sampled`), and `crew/wait-shared.ts` compares a part only when `synced` or `pulls` says it was read after that. A confirmed write of this machine also moves `record_at`, or an answer given right after a tick would wait for the next round.

Once ticks read the hub too (phase 7), both sides have the same source. Then `sampled` can go.
