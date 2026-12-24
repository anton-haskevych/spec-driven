---
kind: gotcha
applies-to: [phase 5, 7]
created: 2026-12-23T23:39:49-08:00
---

# A confirmed message 2 ends a park whose answer was message 1, also when 1 never arrived

`readReport` keeps the highest `Spec-Ack` and ends a park when that is at least the number of its answer (`crew/rules/cloud-report.ts`). So don't send
message n + 1 while the answer n is unconfirmed: the park would end and the worker would never hear the answer. Tried with the real function.

Since phase 5 the answer goes out again first (`crew/rules/cloud-step.ts`), and `crew message` refuses until it is confirmed. Every later message names the numbers that may never have arrived and says that
nothing in them is open, so never send one while something still is.

Seen in the same run: any commit after a "done" makes the worker "working" again, also one that only confirms a message. The rules tell it to say "done"
again.
