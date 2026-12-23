---
kind: gotcha
applies-to: [phase 5, 8]
created: 2026-12-23T04:49:04-08:00
---

# A session that goes on gets back only the place its command is about

A session can have several ended rows, from phases it worked on days ago. Looking after all of them on its first command
would give each its slot and folder again, and then `claim take` for the next phase is refused by its own old row. So
`dispatchWithCrews` looks after one row at most: the one whose end would refuse this command (`ownEndInTheWay`), or the
one a crew sent to this folder for this phase. The tick does the same for whoever left within the last hour.
