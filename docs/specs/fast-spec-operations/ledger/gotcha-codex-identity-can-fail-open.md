---
kind: gotcha
applies-to: [phase 12, load-bearing]
created: 2026-12-23T18:08:58-08:00
---

# Without a known session every ownership check passes

When `ownSessionId` (`sessions/own.ts`) answers nothing, `ownershipCheck` refuses nothing, because it finds no rows of anybody. It reads the environment for both apps, and answers nothing when that names none or both. So an entry has to refuse to run without an identity: `spec.ts` refuses when `CODEX_THREAD_ID` is set, and the Codex entry refuses without one.

A Codex session also can't trust what is missing from Claude's list. `mayMissSessions` keeps such a claim unknown in `claims/world.ts`, `claims/held.ts` and `crew/claim-evidence.ts`. Losing it makes a claim whose session isn't listed look abandoned. Whoever adds a caller of `heldClaims` passes `own`.

A stubbed dispatcher stays green through all of this. Use `crewInHub` (`tests/crew-in-hub.ts`): real dispatch, real hub, fake hosts.
