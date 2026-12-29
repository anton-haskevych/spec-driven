---
kind: gotcha
applies-to: [phase 2, 7, 9, 10]
created: 2026-12-29T03:21:00+00:00
---

# Match a merged lane to its own PR before checking commits

Recording the final merge omits the head from lane copies. An already merged lane
may still point to an earlier release. Match its number and merge SHA against the
original or archived PR. An unread commit cannot prove either inclusion or exclusion.
