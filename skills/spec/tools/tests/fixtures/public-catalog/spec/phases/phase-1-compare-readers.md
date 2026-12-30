---
needs: []
work: design
code: false
---

# Phase 1 · Compare the readers

**Goal:** Recommend whether to switch to a persistent reader.

**Outcome:** We know whether a persistent reader gives visitors the right hours in bursts and what it costs. Nothing changes on the site.

## Implementation guidance

Compare the current reader with a persistent one, because visitors get no hours or old ones in bursts and stood at locked doors. Test both before the lookups are merged, with today's traffic and with traffic as it would look after the merge. The three credits a month cover extra edge caching only, so estimate hosting on its own. The [burst sample](../technical.md#burst-sample) is older than the current connection limit, so measure again. Going live with the persistent reader is only a proposal, and keeping the current one is a good answer. Say what would change your recommendation. Phase 2 uses your inputs either way.

Judge right hours and the slowest answers first, then database room, recovery after a burst and extra cost. [Runs](../technical.md#runs) says what to keep apart.

## Deliverables

- [ ] Save the inputs and results of both readers with today's and simulated merged traffic
- [ ] Recommend whether to switch, with the evidence, the hosting estimate and what would change the answer [D1]
