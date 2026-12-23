---
kind: gotcha
applies-to: [phase 5, 8]
created: 2026-12-23T04:09:21-08:00
---

# A start that came to nothing leaves a row and an event

The old reservation of a failed start was deleted. A row never is, and its end is an event. A pass that is woken by events
and starts the same phase again would wake itself, and fill the table with one row per try.

So a background pass leaves a phase alone for 5 minutes after its last start came to nothing (`failedLately` in
`commands/crew/crew-board.ts`), and the overseer's own tick tries at once. Several failed starts of one phase are one line
for the overseer.
