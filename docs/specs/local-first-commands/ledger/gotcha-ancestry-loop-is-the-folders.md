---
kind: gotcha
applies-to: [phase 1]
created: 2026-12-29T20:20:19-08:00
---

# The history loop is one question per folder, not per PR

Wave 0 counted 70 one-by-one ancestry checks and the plan put them on `gitAncestry`. Measured on two real clones that one runs at most once per board. The loop was `mergeBaseOf`, asked again for every folder when main moved.
