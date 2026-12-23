---
kind: decision
applies-to: [phase 5, 8]
created: 2026-12-23T02:27:39-08:00
---

# Old overseers lose the right to start before anything else moves

Positions: fence at once and let running workers fail, or wait until they finish. Waiting alone never ends, because old overseers keep refilling their slots, and a fence at once keeps a running worker from saving its note.

So `crew-members.json` moves away first, for the whole computer. Without it, and with `crew-members.json.current` left in place, older versions can't start or refill a crew, and their workers can still tick, write and release. Then each clone waits only for workers its host shows running. There is no "move now": closing those sessions does the same. Phase 8 can use the same order.
