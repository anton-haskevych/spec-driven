---
kind: gotcha
applies-to: [phase 11, load-bearing]
created: 2026-12-23T19:22:22-08:00
---

# Whoever judges a close reads the folder's edits last

Asking origin, GitHub and the board takes seconds, and somebody can write in the folder meanwhile. `gatherCloseFacts` (`close/gather.ts`) read the edits first for an hour of phase 11, and a file written during the board's last look was missed. A real Git test caught it (`record-tick-offline.git.test.ts`, "a local edit during the final board probe"), `bun run verify` doesn't run that one.

`finish` looks twice, before its steps and before it gives the claim back. The second look has to be a whole new one.
