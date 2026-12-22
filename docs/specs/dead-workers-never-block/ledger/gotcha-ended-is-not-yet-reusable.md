---
kind: gotcha
applies-to: [phase 2, 4, 6]
created: 2026-12-21T22:33:02-08:00
---

# Ended does not mean its slot, target or folder can be reused yet

Three write fences stay after `livenessOf` says ended:

- **Slot.** A crew Claude worker can be resumed by hand, so `endReceipt` in `crew/ordinary-recovery.ts` marks its launch (`endedLaunchKey`) and reads liveness again inside that transaction. Until the mark is saved a launch still counts the slot. A reservation with no saved session cannot be marked and stays charged. Phase 4 clears it.
- **Target and folder.** `nextSlot` and `updateBackground` in `crew/reservations.ts` refuse any reservation, and `canDispatch` any claim, on the same target or folder, ended or not. Refuse these before a folder is placed, by name.
- **Never use the mark as an answer.** A marked worker that is seen running holds again.

A fast test that builds deps with `crewDepsOn` gets Claude facts derived from its own roster, where an unfinished job has a live process. A test about a crashed worker must set `workers.claude` to `readClaudeWorkers` on a temporary home, as `crew-capacity-restart.test.ts` does.
