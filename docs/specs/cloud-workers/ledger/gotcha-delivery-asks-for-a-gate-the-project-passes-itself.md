---
kind: gotcha
applies-to: [phase 5, 6]
created: 2026-12-23T23:39:49-08:00
---

# Delivery asks a person for a gate that `crew.self-approve` already passes

A worker here ticks such a gate itself, with the settings as evidence (`execute.md` §3). A cloud worker can't: no commit gives an approval. Its brief
tells it to go on without asking, so a phase isn't parked overnight for it. At "done" the gate is still open, and `askApproval` in
`commands/crew/cloud-ports.ts` puts the question on the board all the same.

Nothing goes wrong, but the person is asked for something they gave a standing yes to. The fix belongs in `askApproval`: when the settings name the
phase's gate kind, tick with the same evidence a worker here writes.
