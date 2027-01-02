---
kind: decision
applies-to: [phase 7, 8]
created: 2027-01-01T21:47:59-08:00
---

# A stuck spec is told after its second failed try, and a wait isn't ended for it

The phase named `crew/wait-shared.ts`. A line from there also wakes the coordinator, which uses it up, and while the coordinator runs the overseer's wait never gets that far. An overseer ticks after each wait, so the foreground tick says it. All four reviewers of the council said not to tell a single failure: it heals in five minutes, and nobody has anything to do.

Not on stderr beside a command: the skill throws the stderr of `context` away, and a line that is said once must not go there.

A settle that failed as a whole is only written down (`judged_projects.failure`). Nobody hears of it unless GitHub is silent, which has its own line.
