---
kind: decision
applies-to: [phase 11, load-bearing]
created: 2026-12-23T19:44:30-08:00
---

# `finish` never asks a step whether it worked

The council wanted typed results from release and session end. `finish` needs none: after the send it reads all facts again, and after giving back it reads its claims again. What a step said is only printed. So no words are matched, a step that half worked counts for what it did, and a run that died goes on from the same reading.

A new step has to leave something the facts show, or be one that never blocks (`tidy`, `clean-up`). `close/finish.ts` holds the order, `tests/close-finish.test.ts` kills it at every effect.
