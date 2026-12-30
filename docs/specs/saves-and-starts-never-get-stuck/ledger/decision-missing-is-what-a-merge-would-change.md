---
kind: decision
applies-to: [phase 4+]
created: 2026-12-30T03:04:08-08:00
---

# What is missing on main is what merging the branch would change there

`prepareSave` and `close-check` both ask `mergeTree(main, HEAD)` which documents of main would change. They don't compare HEAD with a merge base.

With several merge bases a document that was put back to one base's text looks unchanged against that base, and main keeps the other text for good. 2 of 4 cases lost it, with the merge none (`research/2026-12-30-probes/doc-put-back.ts.txt`). The comparison also names documents that only a teammate went on with.

Rejected: comparing with every base. More rules, and it still names the teammate's.
