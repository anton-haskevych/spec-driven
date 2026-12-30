# Phase 5a: persona council on the plan (2026-12-29)

Scope: locks and a refusal go, news and a save message take over, with old and new versions on one hub. Council: Robert C. Martin (coherence across the use case, layers, maintainability), Martin Kleppmann (mixed versions, races, half-done steps, smells), Kent Beck for the agent who reads it (wording, tests, clean code).
Inputs: the recon and preflight notes beside this file. Opinions from reading, no tests were run.

## Verdicts

| Question | Martin | Kleppmann | Beck |
|---|---|---|---|
| Locks and refusal go | yes | yes | yes |
| One optional object for new facts | keep | keep, name it `details` | keep |
| Who works there is read by the planner | move out | move out | move out |
| First test as proposed | can pass with locks left | same | proves saving, not telling |

## Adopted

| What changes in the plan and where | Why |
|---|---|
| A format number in the listener's stamp (`sessions/listeners.ts`, `seenBy`). The first hook after an update then fills in `details` while nothing moved, also after an older version rewrote the row | All three. The plan change itself is what usually moves the stamp, so the first one would be compared without `details` and lost |
| `readAssignments` leaves `prepareRevision`. The preview command adds it for display, and one place around `saveRevision` reads it after a confirmed save | All three. It is only presentation now, and it reran on every attempt. An unreadable hub can't stop a save |
| `saveRevision` and `reconcile` say `confirmed` beside their line, so every way to a confirmation tells, a retry too | Martin, Kleppmann. There are several exits |
| One line per phase, a cloud worker wins over its own claim | Beck, Kleppmann. A cloud worker has a row and a claim that looks local |
| `crew message` with the id it accepts and `--spec` is printed only for that crew's overseer. Everybody else is told which overseer to ask. Without a session it is still starting | Checked: `message-worker.ts:38` refuses others |
| Nobody is promised "with their next step". For plans in files the line says that they get no news | `board-now.ts:31` reads the board only |
| A retired phase says why, a task that went to another spec says so | Beck, Kleppmann. "removed" can make a worker drop work that goes on elsewhere |
| Gate, kind and outcome come before the other changes, because only five are shown | Beck |
| Kind is compared only when both sides have `work` | Beck. Filling it in on an old phase is no change |
| Old or new comparison is chosen for each phase, for both sides at once, in a file of its own | Kleppmann. `news-rules.ts` has 217 lines |
| First test: the claim is on origin too, and the only ref pushed is the board's. Then unreadable hub, lost reply with retry, cloud worker for its overseer and for somebody else, old row then quiet hook then a change | All three |
| Simulator credits a new fact only when its line names it | Beck |

## Not adopted, and why

- **Compare only plan fields, so that a tick between preview and apply doesn't refuse** (Martin offered it as one of two). The preview holds whole task lists, and writing them would drop the tick. All three would leave it. Phase 6 replays the change instead. Until then the answer is to preview again.
- **`plan show <spec> --phase <id>` instead of "Reread it"** (Beck). The words are agreed in `design.md`, and the guide says how to reread.
- **Subscribe an overseer of the whole board to every spec** (implied by two). It would hear everything. Its wait already ends on a plan change, and the save names it for a cloud worker.

No forks.
