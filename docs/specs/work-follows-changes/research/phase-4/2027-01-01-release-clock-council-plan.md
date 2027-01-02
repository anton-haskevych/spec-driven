# Phase 4: persona council on the plan (2027-01-01)

Scope: a pause rule, who decides when a release is asked again, and a start by the clock among 8 sessions. The risks are a release that waits too long without a word, and settles that follow each other without end. Council: Robert C. Martin (the whole use case, layers, clean architecture), Kyle Kingsbury (clocks, crashes, versions, maintainability), Kent Beck (tests that are green and wrong, smells, clean code).
Inputs: the recon and preflight notes beside this file. Opinions only, nobody ran anything.

## Verdicts

| Question | Martin | Kingsbury | Beck |
|---|---|---|---|
| The shape: pause in `live-rules`, queue and next time in the observer, start in `judged-projects` | fits | fits | fits |
| The second list in `settle-live.ts` goes | yes | yes | yes |
| A merge without a known time is old | only after `mergeTimes` | only after `mergeTimes` | only after `mergeTimes` |
| `runs` in `nextLook` | — | drop | saves 30 s at most |
| The first test | too little | too little | too little |

## Adopted

| What changes in the plan and where | Why |
|---|---|
| `NEXT_READ` goes. `again: 0` means now. Only `noteJudged` writes null, for a spec that was passed over | Martin: what didn't fit would have waited for the next read |
| A merge that is held before its runs were asked gets `checked: 0` | Martin, Kingsbury: a policy that changes would wait up to an hour. 2.141 only sorts and compares `checked` |
| The observer takes `check.merged`, else `mergeTimes`, for the pause only | All three: one silent answer would make a fresh release old |
| `nextLook(checked, merged)` without `runs` | Kingsbury, Beck: looks every 30 s pass the ten minutes anyway |
| The 30 s are their own number in `live-rules.ts` | Beck: `PULLS_EVERY_MS` changes for another reason |
| `checked` is the time of the question, and `Observer.at` goes | Kingsbury: a long settle would be due again when it ends |
| A start by the clock also notes the read it knows, and clears the time | Kingsbury: a null time and a newer read would start one more right away |
| A `checked` later than now, or a time more than a day ahead, counts as come | Kingsbury: a clock that is set back would silence releases |
| `noteJudged` gets `{ read, began }` by name | Beck: two times beside each other |
| Tests: the start by the clock counts starts among eight sessions, and after a dead process. A read that is stored after the settle began still starts one. What didn't fit comes with a clock-only round. One silent answer on a fresh merge. An old failed and a fresh release, and only the fresh one is asked | Beck, Martin, Kingsbury |

## Not adopted, and why

- **A `next` from stored rows when nothing was observed** (Kingsbury): every version since 2.140.1 settles under one lease, so two observers hardly meet. It stays a failure with five minutes. Martin agrees.
- **Fresh merges first in the queue** (Kingsbury): ten take seconds, and the next ten start at once, within 5 s. 40 stuck ones cost a fresh one about one read, once after a sleep.

## Forks for you

None.
