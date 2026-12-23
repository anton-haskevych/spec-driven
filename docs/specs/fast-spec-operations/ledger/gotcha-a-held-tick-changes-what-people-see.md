---
kind: gotcha
applies-to: [phase 8, 9, 10, 11, load-bearing]
created: 2026-12-23T13:29:21-08:00
---

# A change that waits makes the visible plan differ from the board for hours

A tick can now wait for a release from its seal to the next branch. All that time `readPlans` shows it as done, while the board doesn't have it. Whoever compares a plan with the board before writing, or decides what the remote has, must read `plans.published ?? plans`. `crew continue` compared the visible plan and refused with "The spec changed", so the tick waited for the continuation and the continuation for the tick. Found by `release-hold.git.test.ts` on December 23.

`planVersion`, claims and questions are safe, because only confirmed ones count there. When you write a direct change to the board (`writeRecord`), check where its "before" comes from.
