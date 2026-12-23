---
kind: principle
applies-to: [phase 5, 6, 8, 9, load-bearing]
created: 2026-12-23T01:57:23-08:00
---

# Break each rule on purpose before you trust the simulator

After writing a rule, change it to the wrong thing and run `tests/simulator/`. If it stays green, add a check or a named case. First make sure the run is green without the change, or every break looks caught.

In phase 4 the first version passed thousands of random orders and still let 10 of 25 broken rules through. Checks that read our own rows were blind. Those that read the fake host's sessions were not. `MOMENTS` in `tests/simulator/checks.ts` makes a run fail when the fixed seed never reached a lost start, a takeover in the middle of a start or a worker that came back.
