---
created: 2026-12-31T21:13:55-08:00
updated: 2026-12-31T21:18:47-08:00
status: prep
area: [tools, tests]
domain: [spec-workflow]
scope: [improvement, refactor]
related:
  - local-first-commands: owns the hub and the one background sync this builds on
---

# Work Follows Changes Spec — prep stage

Reconnaissance in progress. See `product-brief.md` for the business intent and `research/` for verified codebase findings. `seed.md` is the origin record. `/spec create work-follows-changes` writes the spec body once recon is locked, and finalizes this metadata.

## Requested deliverables

- "how do we solve it once and for all and gain a 100x improvement for it?" Measured on a board of real size, with and without a backlog.
- "how do you prevent it from happening again?" A check that fails before a release brings the cost back.
- Look at retries and caching as possible cover-ups: "Sometimes it's just a cover-up for a bad design in the first place."

- "Let's check the symptoms first, and then let's check and understand which layer of the system is responsible for that issue." (Anton, 2026-12-31, after the first two waves)
- "how does this code from the entry point to the output point get traced down? What are the performance indicators and traces of each of the parts?"
- "why is it [...] taking more than a few seconds, or [...] not even less than half a second?"

## For the plan

**Anton's ideas to weigh, not decisions** (2026-12-31)
- One global state across the whole thing, as in React.
- "we don't need to be anchored to the solution". This also covers the agent's list below.
- The remote could be Git, a server of our own or something else. It only has to bring people together in the end: "whatever I do, whatever my teammate does, is aware of each other eventually".
- Behavior that was "reinvented here and there" may need an architecture, for example a hexagonal one, and not single fixes.

**What the trace says** (`research/2026-12-31-wave-3-which-layer-is-sick.md`): the hub stores facts but not what follows from them, so every reader works it out again and asks Git for it.

**Recommended by the agent, not confirmed by Anton**
- A change puts its spec in a queue in the hub and a settle takes only those. Rejected: a longer interval, it only hides the cost.
- One process per computer does background work, others only leave a mark. Rejected: each session starts its own.
- Git facts are gathered before the write. The retry only compares and applies them.
- Answers between two commits never change and are stored once. Nothing that can change is cached.
- After a rule change old data is worked off in small batches.
- Limits that fail: a test counts Git processes with a backlog, and a background job over its time limit stops and says so in the hub.

**Measured on 2026-12-31, one Mac, 156 specs, about 80,000 commits**
- With the backlog: 1,916 Git processes for one comparison, 563 different questions, 73 merges found. At load 100 to 187 one Git question took 0.2 to 0.5 s.
- After the backlog landed: 20 processes, 0.36 s, nothing found, for the comparison. One whole settle takes 141 Git processes and 2.28 s with nothing to do. The target is 0.
- All history read once: 0.2 s on a quiet Mac, 4 to 6 s under load. 120 sampled answers matched Git.
- The measurement covers the comparison of PRs with the board. It leaves out the writes, the release checks and everything else a settle does.
- PR #224 (2.140.1) added the lease and the memo. Jobs then finished in under a minute, one at a time.

**Likely, not proven**
- 2.140.0 set off the overload. It changed what proves a merge, and the load rose minutes after its install. Nobody compared both versions on the same board.
- Jobs started over because the board moved while they computed. Seen: competing pushes to the same ref, and one job finished after most of the others were stopped.

**Settled while prepping**
- This is its own spec. `local-first-commands` built the hub and the one background sync, and is finished and live.

**Unknown**
- Nothing from the first wave. It found the other jobs that plan inside the retry: board upkeep, cards for published specs and the release write.
