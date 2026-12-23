---
kind: gotcha
applies-to: [phase 5, 8]
created: 2026-12-23T04:49:04-08:00
superseded-by: decision-commands-run-side-by-side.md
---

# Changing commands never shut each other out

`withLegacyLease` lets any number of changing commands run at once. Only an exclusive lease (the move, the main folder's
fast-forward) and the crew's lease keep them out, and nobody but `reservation-transaction.ts` takes the crew's. So the
scopes of a pickup, a preparation or a named spec decide nothing any more once reservations are gone. A worker's first
commands need no exception. What still counts: `edit:`, which tells a crew that a board edit is under way
(`crewLeaseProblem`), and the `prepare:` prefix, which `outsideWrites` looks for.
