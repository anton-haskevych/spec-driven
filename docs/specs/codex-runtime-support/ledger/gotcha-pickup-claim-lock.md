---
kind: gotcha
applies-to: [phase 2q, phase 2r, phase 2s, phase 6]
created: 2026-12-13T00:04:00-08:00
---

# A pickup must recognize its own claim lock

During implicit execute or confirmed resume the caller still needs to verify the original selection at claim time. Starting fresh writer discovery inside that check rejects the caller's own pending claim as an unknown writer. The older implicit caller test reached this refusal even with its prescribed reply.

Use the fresh board inputs from the guarded claim read for that comparison. The cycle reader verifies both participating sources and permits only the exact lock while advancing that claim. Keep ordinary discovery strict, revalidate the native turn and check the original suggestion independently of the chosen phase. An interrupted alternative must never authorize a second attempt on the suggestion.
