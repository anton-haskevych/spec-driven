---
kind: gotcha
applies-to: [phase 5]
created: 2026-12-23T23:39:49-08:00
---

# A confirmed message 2 ends a park whose answer was message 1, also when 1 never arrived

`readReport` keeps the highest `Spec-Ack` and ends a park when that is at least the number of its answer (`crew/rules/cloud-report.ts`). So don't send
message n + 1 while the answer n is unconfirmed: the park would end and the worker would never hear the answer. Tried with the real function.

The rules tell the worker to ask again when it sees a gap. That is the second net.

Seen in the same run: any commit after a "done" makes the worker "working" again, also one that only confirms a message. The rules tell it to say "done"
again.
