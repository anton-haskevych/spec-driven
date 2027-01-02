# Phase 7 preflight (2027-01-01)

## Findings that change the plan

1. **Speak in the tick, not in `wait-shared.ts`.** See the recon. A string from there makes the coordinator tick and uses the line up unheard.
2. **The limit itself makes false facts** (`git-answers.ts:72-74,94-97`). "Ran out of time" has to stay unknown in both helper questions, or a slow Mac makes a board say that a merge isn't owed.
3. **"At once" after the minute can turn for ever.** Order is fixed and failures aren't kept. Three hanging specs at the front use up 60 s each time, and the specs behind them are never asked. Answers that can't be kept (short ids, a cut clone) have the same effect.
4. **Four different things are called "unsure" today** (`settle.ts:54-58`): Git failed, the board refused, a question came up inside a write, no room in one write. Only the first two are for people. The others are normal and come right with the next settle.
5. **`release_problem` was the only place with the raw error of a settle that failed as a whole.** When nobody writes it, that text has to go to `problems` too.
6. A background settle can't tell anybody, and a worker's command would use the line up.

## Design

| Decision | Owner |
|---|---|
| How long one local Git may take | `look-main.ts` wraps the runner (`core/run.ts`) |
| Whether this spec may ask Git now | `plan/spec-evidence.ts`, from a `mayAsk(spec)` that `settle.ts` gives it |
| Why nobody knows | `plan/stored-answers.ts`: "failed" becomes `too slow`, `unreadable`, `origin silent` |
| What a stop means for next time: since when, next try, told or not | New pure `sync/stopped-rules.ts` |
| The row | `sync/judged-projects.ts`, column `problems` |
| Who hears it | `commands/crew/tick-crew.ts` beside `hearKept`, and `dispatch.ts` beside `silenceLine` |

## Amendments

1. `answerBook.asking(hears, mayAsk)`: when it may not, only kept answers. Unknown stays "not asked", and isn't remembered as an answer.
2. `mayAsk(spec)` is false when 60 s are over, when a Git question of this spec failed in this settle (so one spec costs 20 s and not 60), or when its next try hasn't come.
3. The shallow check and `cat-file -e` say "unknown" when they ran out of time.
4. `Unwritten` gets `later` beside the refused specs, filled from `Refusal.waits` and from "no room". Only refused ones become problems.
5. The ending "time was up" starts again at once only if this settle kept at least one answer. Otherwise after 5 minutes.
6. A problem: spec, reason, raw text, since, next, told. Next = the time since it began, at least 5 minutes, at most an hour. It goes when the spec was judged without a stop. A spec that wasn't asked about keeps it.
7. `noteJudged` takes the earliest of the ending's time and the problems' times.
8. Stop writing `release_problem`, and drop `releaseProblem` from `Freshness`.
9. Priority 19 in `look-main.ts` for `--settle` only, before the clone is opened.
10. A line is said after the command ran, not to a crew's worker, and not beside `silenceLine`.

## First test

As in the recon.

## Defaults applied

- The wait isn't woken. The overseer hears it in the tick that follows each wait, 30 minutes later at most.
- No limit on how many lines: several specs with one reason come in one line.

## Open, for the council

- Is a settle that failed as a whole told too, and how? [design.md](../../design.md#what-people-and-agents-read) has words for a spec only.
- Is a single failure told, or only one that lasted past a second try?

## Forks for you

None so far.
