---
kind: gotcha
applies-to: [phase 7aa+]
created: 2026-12-30T01:49:56-08:00
---

# A push without an answer can arrive after its claim was given back

A claim is pushed on the condition that its ref is absent. When the answer gets lost and the claim is pushed again, given back and deleted, the first push can still be under way. It then finds the ref absent and holds the phase for nobody.

So `pushed_at` stands before every push, whoever takes the phase over inherits it, and nothing is pushed again or forgotten for two minutes after it (`canStillArrive` in `claims/unsent-rules.ts`). An answer of any kind clears it.
