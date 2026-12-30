---
kind: decision
applies-to: [phase 3, 6, 7]
created: 2026-12-30T21:30:00+00:00
---

# A setup or check worker that ended with a question didn't fail

A worker that can't tell whether an outside change happened has to ask. Counted as a try, it would be the second one after the break, and the crew would refuse the phase as soon as the question is answered. So `measure` saves `asked` in `Closing` when a question about the phase came after the launch, and `crew/attempts.ts` leaves that try out. The phase waits while the question is open, and every answer needs somebody, so this can't go on by itself for ever. A task it finished still counts as progress.
