---
kind: decision
applies-to: [phase 3]
created: 2026-12-25T23:19:31-08:00
---

# A saved change names the first version that can read it

When a saved change gets a shape that older versions can't read, pass `needsWriter` with it (`record/unsent.ts` → `Saving`). The insert
raises the computer's minimum in the same transaction, a rebuilt hub takes it from the rows that are left, and whoever saved it
starts a sender for every project with something left. The hub learns a number and nothing about plans.

It stops every older session on the computer until it restarts, so give it only to a change that an older sender would drop.
A renamed command is no way around that: older senders keep it waiting and let later changes of the phase pass.

Phase 1 checked the real 2.108.3 sender in a throwaway hub. It pushed nothing and dropped nothing.

Phase 3 keeps the existing stored shape. `record/replay.ts` classifies contradictory changes for recovery before any sender callback. `sync/send.ts` retains these and rejected notes through `record/displaced.ts`.
