---
kind: gotcha
applies-to: [phase 2+, load-bearing]
created: 2026-12-22T01:30:54-08:00
---

# Claude keeps the process of a finished job for an hour

A background job that ended its turn, `done` or `blocked`, keeps its process with session status `idle`. The daemon retires it after 60 minutes (`~/.claude/daemon.log`: `bg retire … settled, idle 60m`, `idle-prompt, idle 61m`). The December 21 sample of 18 finished jobs without a process only had older jobs, so "a live process wins over a finished job" made every normal handoff hold its slot for an hour.

`ProcessFact` has `idle` for this. `livenessOf` ends an idle worker when its job is finished and it holds no claim, or when it took its claim and gave it back with nothing in flight. The claim receipt beside the pickup file proves the second one (`crew/claim-state.ts`). What the last message says never matters. An idle worker that still holds its claim, or asked before it took one, waits and the tick asks it to hand off. A permission prompt, a background shell and any unknown status count as running.

Replay: worker d245fd2a on December 22 handed off, asked for a new session and was held as "missing verified worker shutdown".

**The job state is no proof of work either.** Worker 1d46c728 on December 22 pushed, released its claim and ended with "Left: phase 6 and final PR". Claude kept its job as `working` with nothing in flight, and it would have held its slot for an hour. A released claim now ends an idle worker whatever its job says, unless the job changed under two minutes ago: processes are read before jobs, so it may have woken up in between.

**`crew wait` does not see this turn end.** It watches job states (`crew/roster.ts`), and this one stays `working`. The claim release wakes it, but the worker is then still finishing its turn. So the tick closes such a worker at the next wake for another reason, or at the 30-minute heartbeat at the latest. A sooner wake would need the liveness reading inside the wait, saved with the handled changes so that it wakes only once.

An idle `working` job that still holds its claim gets no "Hand off now" line (`crew/tick-step.ts` looks for `blocked` or `done`). It is settled when Claude ends the process.
