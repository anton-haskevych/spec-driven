---
kind: gotcha
applies-to: [phase 4+]
created: 2026-12-22T01:19:05-08:00
---

# A terminal tab is reserved before its session exists

`launch execute` saves a reservation with a session id and only then opens the tab. Until the tab starts there is no process, so "no process and no job" would read as ended and the next tick would free the phase under it.

The reservation of an ordinary session carries no time, and a new key would break older readers. Its `generation` is a UUID nobody reads into, so a tab now gets a UUIDv7 (`tabGeneration` in `crew/worker-facts.ts`) and counts as just started for ten minutes. A session that took its phase itself was already running and keeps a random one.
