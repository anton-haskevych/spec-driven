---
kind: decision
applies-to: [phase 3+]
created: 2026-12-22T23:42:18-08:00
---

# A rotation has its own table, and shares the start code with workers

A rotation could be a row in `workers` with the target "overseer". Then tick, wait, slots and finish would each have to skip it, and one open rotation per run would need its own index anyway.

It gets the table `rotations`. The function that starts a session, saves who it is and settles a lost answer is the one a worker's launch uses. A second copy of that recovery is what the prior-art review warned about.
