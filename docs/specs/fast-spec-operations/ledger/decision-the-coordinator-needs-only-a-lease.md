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

- Whoever starts it takes the turn first and hands the lease to the new process (`startCoordinator`). So two starts at once
  need no lock, and nobody waits for the process to answer. One that never comes up loses the turn after 30 s.
- Only a newer version takes the turn away, by giving the old lease back in the same change. The old holder can't renew then.
- It gives its turn back in a change that sees no running crew. A crew that starts at that moment is seen, or finds no turn.
- A tick runs in a process with the Claude folder of that crew's overseer (`CrewRun.home`), or its new workers start in
  another one.
- It never says anything to the overseer. A tick that failed twice, or a crew that can't be watched, leaves `news` in `told`,
  and the overseer's own tick shows what is wrong. A board that can't be read tells nobody.
- It leaves a paused crew alone, so the wait of a paused crew looks itself although somebody has the turn.
