---
kind: gotcha
applies-to: [phase 12, load-bearing]
created: 2026-12-23T18:08:58-08:00
---

# Without a known session every ownership check passes

`ownSessionId` (`sessions/own.ts`) knows a Codex session only inside `withCaller`. Without it the answer is undefined, and `ownershipCheck` then refuses nothing, because it finds no rows of anybody. So the commit that removes `withCaller` from a path has to make `ownSessionId` read `CODEX_THREAD_ID` itself, and the Codex entry refuses to run without an identity.

Three more places take "is there a caller" for "I am Codex": `crew/gather-liveness.ts` (would ask Claude's list for a Codex id and then trust nothing in it), `crew/claim-evidence.ts` and `unlistedMayRun` in `claims/world.ts` and `claims/held.ts`. Losing the last one makes a claim whose session isn't listed look abandoned.

A stubbed dispatcher stays green through all of this. Use `crewInHub` (`tests/crew-in-hub.ts`): real dispatch, real hub, fake hosts.
