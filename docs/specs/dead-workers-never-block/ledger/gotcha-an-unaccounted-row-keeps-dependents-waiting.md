---
kind: gotcha
applies-to: [phase 4+]
created: 2026-12-22T00:54:29-08:00
---

# A bare row of a done lane phase stays until its work is found

A row without a reservation and without a release fact is the only trace of its launch. If it closed with "cannot tell", the phase would have neither commits nor a closed launch and would read as landed. `judgeLaunch` in `crew/settle-launch.ts` keeps such a row, only for a phase whose lane merges into `feat/<spec>`. Its end is read from the published lane. It holds no slot.

The launch's first commit is never subtracted when looking for unmerged work: a second launch can start on the first one's unmerged fix.
