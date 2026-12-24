---
kind: decision
applies-to: [phase 7a, general]
created: 2026-12-24T05:22:11-08:00
---

# After a cloud start that never arrived, a crew sends nobody there by itself for an hour, then one at a time

In the trial another project's setup script broke the shared environment. Claude still said "started", and only a missing first push shows it. Without a hold a crew with a number walks its whole queue through that.

- The newest start that never arrived counts, by `madeAt`. Only one that was made after it can end the doubt: older workers push on whatever happened to new machines.
- Only closed rows count, and the hold ends by the clock alone. A paused crew never closes its rows.
- Work goes on here, a person's own launches always go, and the phase itself stays here
  (`decision-a-crew-sends-a-phase-to-the-cloud-once.md`): as the first in the queue it would be tried again and again.
- The simulator judges by whether the machines really come up (`trouble` in `tests/simulator/cloud-world.ts`), never by asking the rule.
