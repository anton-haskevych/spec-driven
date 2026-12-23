---
kind: decision
applies-to: [phase 5, 8, 9]
created: 2026-12-23T04:24:07-08:00
---

# The coordinator's turn is a lease in the hub, and nothing else proves that it runs

`COORDINATOR` in `crew/coordinator-turn.ts` names the lease. Whoever holds it looks after every running crew with an
overseer. The socket, `coordinator.json`, the supervisor and the grants go away with it: a lease that runs out says the same
as a process that died, and a wait then looks itself (`commands/crew/wait-crew.ts`), so nobody has to restart anything. The
next tick starts a new coordinator.

This goes further than the council's default (`research/phase-5/2026-12-23-5.2-preflight.md`, "keeps its socket"). The
socket answered three questions: does it run (the lease), what changed (the hub and the 2 s look), and when is the next check
(only shown to people).

- A newer version takes the turn by giving the old lease back by its epoch. The old holder can't renew it then and ends.
- A pass needs the Claude folder of the crew's overseer, or its new workers start in another one. The run has no field for
  that yet: add `home` to `CrewRun` and give it to the pass as `CLAUDE_CONFIG_DIR`.
