---
kind: gotcha
paths: [skills/spec/tools/tests/simulator/computer.ts, skills/spec/tools/tests/simulator/carrying.test.ts, skills/spec/tools/tests/simulator/fake-hosts.ts]
seen-in: [work-kinds]
created: 2026-12-26T17:01:00+00:00
---

# Keep the simulator's observed lease and worker across waits

A takeover that saw an empty phase must still ask origin for an absent claim after it waits. Reading the claim again gave the stale attempt permission to replace a new cloud worker in seed 503005978, case 251.

Check the owner before settlement. The cloud check allows a person's takeover and the eventual error can be a missing handover note. Exercise an interrupted row change separately, since a refused push never reaches it.
