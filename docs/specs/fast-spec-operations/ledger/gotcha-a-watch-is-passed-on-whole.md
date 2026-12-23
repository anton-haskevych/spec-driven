---
kind: gotcha
applies-to: [phase 5, 7, 9]
created: 2026-12-23T04:37:48-08:00
---

# A crew's watch is never copied with a spread

`handled` of a `CrewWatch` is a getter, because another look can be saved while somebody watches. `{ ...watch, close }` reads
it once and keeps that answer, so every later look is compared with an old one, and a crew without a look throws at once.
The types don't notice. Hand the watch on whole and put new members beside it (`watch` in `coordinate-crews.ts`), or write
the getter again (`forOverseer` in `wait-crew.ts`).
