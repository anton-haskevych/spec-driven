---
kind: gotcha
applies-to: [phase 4+]
created: 2026-12-21T23:54:53-08:00
---

# A refused result reads as true

`releaseBackground`, `bind` and `cancel` in `crew/background-admission.ts` returned booleans and now return results with a reason. `if (!await bind(…))` compiles and never refuses, so a worker would start without its slot. Test `.ok`. `EditInProgress` also has `ok: false`: test for it first where a wait differs from a failure. `cancel` of an independent session still returns a boolean.
