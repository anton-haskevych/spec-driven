---
kind: gotcha
applies-to: [phase 9, 10, 11]
created: 2026-12-23T15:05:32-08:00
---

# Check what a command said, not only what it left behind

Both gaps the two-person simulator found on December 23 left tidy tables. A late take-over was undone correctly, and the person who had the phase was never told that their claim went with it. A claim of a command that died stayed on origin, and no look asked for it.

`tests/simulator/told-about-claims.ts` reads the lines the real commands print and holds them against origin. For news in phase 9 do the same: keep what each session was told, and compare it with what happened.

About half of the first failures were the fake's fault: a push that arrived hours later, a process that ended and still counted as alive, a look 10 seconds after the last one. Ask first whether the real thing could do that.

The opposite happens too: a step that does nothing. A look less than 15 seconds after the last one returns at once, so the first version of `news.test.ts` was green with almost no looks in it. Let the time pass inside the step, and list the moments a run must reach (`MOMENTS`).
