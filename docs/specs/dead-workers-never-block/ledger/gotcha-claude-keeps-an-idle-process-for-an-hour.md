---
kind: gotcha
applies-to: [phase 2+, load-bearing]
created: 2026-12-22T01:30:54-08:00
---

# Claude keeps the process of a finished job for an hour

A background job that ended its turn, `done` or `blocked`, keeps its process with session status `idle`. The daemon retires it after 60 minutes (`~/.claude/daemon.log`: `bg retire … settled, idle 60m`, `idle-prompt, idle 61m`). The December 21 sample of 18 finished jobs without a process only had older jobs, so "a live process wins over a finished job" made every normal handoff hold its slot for an hour.

`ProcessFact` has `idle` for this. `livenessOf` ends an idle worker when its job is finished and it holds no claim, or when it asks for something (`blocked`, nothing in flight) after it took its claim and gave it back. The claim receipt beside the pickup file proves the second one (`crew/claim-state.ts`). What the last message says never matters. An idle worker that still holds its claim, or asked before it took one, waits and the tick asks it to hand off. A permission prompt, a background shell and any unknown status count as running.

Replay: worker d245fd2a on December 22 handed off, asked for a new session and was held as "missing verified worker shutdown".
