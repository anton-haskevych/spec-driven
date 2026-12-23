---
kind: decision
applies-to: [phase 1, 4]
created: 2026-12-22T18:40:59-08:00
---

# The run remembers what the overseer read, and only a printed code accepts a change

`crew/plan-inspection.ts` keeps short digests per open phase in the run file, under *Inspected plan*: every task text,
the waits, the gate and how the phase ships. A pick whose digest changed waits, in ticks, previews and targeted launches.

- Finishing a task is not a change. Dropping, rewording or adding one is.
- An open question is left out. It already parks the phase, and its answer reaches the overseer another way.
- A first or taken-over run shows only open tasks that name a release. The rest is recorded without a word.
- Background passes hold and never accept. The coordinator wakes on the same plan change, so a tick right after a
  revision can answer "Crew already scheduling". Tick again.
- A phase that waits for a release and has no code is never shown: no worker picks it.
