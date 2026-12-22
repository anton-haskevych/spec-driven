---
kind: decision
applies-to: [phase 4+]
created: 2026-12-22T01:13:25-08:00
---

# A worker told to stop before it claimed its phase closes, and the phase is not offered again

Decided by the overseer on December 22. An explicit stop is a person's choice, so a normal tick must not undo it. The launch still closes, and the phase gets a `## Stood down` row in the run file, which an ordinary tick skips. `crew launch execute <spec> <phase>` starts it again and uses the row up, so nothing is stuck.

We cannot read what the person wrote. Any message to a Codex worker before its claim counts (`agent.startupFollowUp`), and the tick's line names the command.
