---
kind: gotcha
applies-to: [general]
created: 2026-12-24T09:54:36+00:00
---

# In the crew simulator a process waits for one call at a time, so a tick there starts one worker after another

`tests/simulator/processes.ts` keeps one open call per process. With `atOnce` above 1 the second call replaces the first, and the test hangs until its time is over, without a failure that says why. Play two ticks of the same
crew for things that happen side by side. Several starts inside one tick are tested in `tick-crew.test.ts`.
