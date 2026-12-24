---
kind: decision
applies-to: [phase 4, 5, 7]
created: 2026-12-23T23:39:49-08:00
---

# Which commands the overseer is told to use for the cloud

`oversee-crew.md` §8 was written before the commands. It promises, and phases 4 and 5 make it true or change the line there:

| Words | Command | Settled by |
|---|---|---|
| run it in the cloud, move it there | `crew launch execute <spec> <phase> --cloud` | `technical.md` |
| bring it back here | `crew launch execute <spec> <phase>` without `--cloud` | this phase: the mirror of the move |
| stop it | `crew give-up execute <spec> <phase>` | this phase: the command exists and already needs the user's word |
| a word to it | `crew message <id> "<text>"` | `technical.md` |
| use up to ten there | `crew start --cloud-workers 10` | phase 7 |
| no more cloud today | `crew start --cloud-workers 0` | phase 7 |

"Put two in the cloud" stays two launches: it is said once and means two phases.
