---
kind: principle
applies-to: [phase 3+, load-bearing]
created: 2026-12-22T19:24:56-08:00
---

# Every state that holds a spec names its way out

While `release` exists nobody else can work on the spec, so a refusal anywhere on the path leaves it stuck. The review found six such places, and five came from existing checks that were harmless without a hold.

Before adding or keeping a refusal between the request and the next branch, say what clears it and who does that. `crew continue` refused any lane with unmerged commits, which after an early release is the normal case.
