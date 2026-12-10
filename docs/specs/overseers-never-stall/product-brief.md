# Overseers Never Stall — Product Brief

## Who & what
Anton runs 4–6 overseers at once, each driving background workers on its own spec. He wants every
overseer to keep its crew moving on its own: wait when the machine is full, take its fair turn at
the next free slot, pause and resume cleanly, and never quietly stop.

## Why
Today an overseer only wakes up if it remembers to start waiting. When the machine is full (6 of 6),
a crew with no workers has nothing to wait on and either improvises or stalls. When a worker
finishes, its own crew usually grabs the slot back, so another crew can sit idle for hours. A worker
stuck on a prompt holds its slot all night. Anton finds out only by checking every tab, and twice
this week a terminal crash took every overseer down with it.

## What we'll build
- An overseer can't go idle without something set to wake it, whatever the model remembers.
- One fair line for the whole machine: a crew with fewer workers goes first, a dead or stuck crew
  drops out of line on its own, and two crews never fill the same slot.
- Pause, resume and "continue the same phase" all take their turn through that same line.
- A worker stuck on a prompt too long gives its slot back; its work resumes later.
- Each overseer tab is easy to spot (`oversee*<spec>`, its own color) and shows its state at a
  glance: running k of 6, waiting and its place in line, or stuck.
- Later in the spec: an overseer keeps running when the terminal dies; the tab is only a window on it.

## The real change
The machine's worker slots and each overseer's liveness get one owner on the machine instead of
living in each model's memory, so waking, fairness and the visible state all read the same record.

## Where it touches (product level)
- The overseer's loop: waiting, waking, launching, pausing, resuming
- Every overseer on the machine, across all projects
- The iTerm tab of each overseer
- Background workers stuck on a prompt

## Out of scope
- Adding a "ships straight to main" PR group mid-run (its own idea)
- Keeping the text of a worker's "say if wrong" calls (its own idea)
- An "urgent, go first" override for one spec
- Raising the machine's limit of 6 workers
