---
kind: principle
applies-to: [phase 5, 6, 8, 9, load-bearing]
created: 2026-12-23T01:57:23-08:00
---

# Break each rule on purpose before you trust the simulator

After writing a rule, change it to the wrong thing and run `tests/simulator/`. If it stays green, add a check or a named case. First make sure the run is green without the change, or every break looks caught.

In phase 4 the first version passed thousands of random orders and still let 10 of 25 broken rules through. Checks that read our own rows were blind. Those that read the fake host's sessions were not. `MOMENTS` in `tests/simulator/checks.ts` makes a run fail when the fixed seed never reached a lost start, a takeover in the middle of a start or a worker that came back.

**It must play the production code, and its fakes must be as awkward as the real thing.** Until phase 5 the order of a tick was written only in the simulator, so it proved a copy. Its Claude had no session that stays open after a hand-off and no job file that lags behind a wake-up. Both hid real holes that three reviewers found by reading. When you add a caller, ask what it does that the simulator has its own version of.
