# Phase 7a: persona council on the plan (2026-12-24)

Scope: timing rules, a hold that must end by itself, words that agents act on. Council: Linus Torvalds (the whole design, who owns what), a flight-software engineer (clocks, wake-ups, two ticks at once), a
developer-experience expert (what overseer and worker read). Input: the preflight note beside this file. Opinions, checked against the code.

## Adopted

| What changed in the plan | Why |
| --- | --- |
| Only a start made *after* the dead one lifts the hold, ordered by `madeAt` | All three. An older worker that still pushes says nothing about new machines, and each message overwrites `sentAt` |
| After the hour one at a time, not the full number | All three: else every round burns as many phases as the number says |
| "It is late" is no reason for the hold, only closed rows are | The nudge would end it in the middle, and a paused crew's row would keep it forever. A tried one counts for an hour at most |
| The look keeps "held" when any check of the tick said so | Else a hold that ends between two checks is never waited for |
| The background process reads the limit of the crew's own Claude folder | It read its own |
| An old limit value counts until its week is over | It only grows within a week, so 95% from yesterday is still a reason to stop |
| A dead start is no failed try of its phase | Two would have stopped the phase |
| The flag is turned around: `crew direct … question answer` is the overseer's own, `--their-words` marks the person's. Also by phase, and in later briefs | A forgotten flag must not make an approval |
| `crew answer` no longer claims that the person said it | Nobody saved who did |
| The wrong folder: "run it in X" when that is of the same clone | A new session would be a chore |
| The first push has its deadline in `cloud-worker.md` | It promised 45 minutes |

## Not adopted

- **A phase whose start died may go to the cloud again** (two reviewers). It would be first in the queue each time, so one phase that kills its machine would keep the whole crew out of the cloud. It goes on here, and
  another phase is tried (`decision-a-crew-sends-a-phase-to-the-cloud-once.md`).
- **Keep writing `limitNear`** (two reviewers): no released version has it.
- **A second process waits for the one that asks for the limit**: the value is read again right before the claim.
- **Hold the crew while the limit is unknown**: nobody proposed it after the asking was added. Workers here use the same limit unchecked.

## The other surprises, in one line each

- `crew wait` for one crew per session: a session that directs two crews starts both waits by hand. Filling changes nothing about it.
- `Read before it starts` for "merge-back only" and "released": holds a phase until the overseer's next tick. It is the same for workers here, and no cloud start is lost.
- `phase tick --evidence` refuses "December 24": only a person's or an overseer's tick has evidence. A cloud worker names tasks in commits.
- `plan show` names the Mac for a cloud worker: the claim is made there. `crew overseer` shows the place.
- `crew give-up` waits five minutes for a session that never started: the message can wake it, as it did in the trial, and then the five minutes are its own.
- A cloud worker can't try what needs a real Claude chat: `cloud: false` in the phase's file, or it asks.
