---
kind: gotcha
applies-to: [phase 8+]
created: 2026-12-23T13:42:10-08:00
---

# Everybody who takes a lease of one name asks for the same time

`take` (`hub/lease.ts`) reads a lease that ends later than the caller could have asked for as set by a clock that has since gone back, and takes it over. So a round that asks for one minute takes the turn of a publisher that asked for thirty, in the middle of its push.

Keep one constant beside the name, in the one module that takes it, as `workspaces/main-folder-turn.ts` and `record/sending-turn.ts` do. A holder that can die early signs with `processHolder`, and `takeLease` gets `processGone`, so a long time does no harm.
