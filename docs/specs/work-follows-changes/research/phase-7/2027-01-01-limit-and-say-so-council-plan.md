# Phase 7: persona council on the plan (2027-01-01)

Scope: limits and backoff of one background job, what it saves about a stop, and who hears it. Council: Robert C. Martin (layers, coherence of the whole use case), a SpaceX flight-software engineer (loops, starvation, clocks, versions), Linus Torvalds (what can go, smells), an on-call engineer who designs alerts (who reads which line, test value).
Inputs: the recon and preflight notes beside this file. Opinions only. Nobody ran the tests.

## Verdicts
| Question | Martin | SpaceX | Torvalds | Alerts |
|---|---|---|---|---|
| Design | fits, 5 corrections | fits, 5–7 need repair | fits, delete three things | fits, speak less |
| A settle that failed as a whole | keep the raw text, tell nobody | the same, and blame a failed write on its specs | keep the raw text | as SpaceX |
| A single failure | tell after the second | the same | the same | the same |
| Speak beside every command | yes | yes | no | no |

## Adopted
| What changes | Why |
|---|---|
| "failed" stays one value and carries reason and raw text | Torvalds, Martin. Readers of "failed" stay as they are, and the raw text had no way to the hub |
| `settle.ts` says time and next try. `spec-evidence.ts` stops a spec whose Git hung, and keeps "withheld" apart from "came up inside a write" | Martin, Torvalds. One flag for both would read a backlog as a failure |
| Without leave the whole finder is the kept one | Martin. `known(question, ask)` would still ask |
| "Time was up" goes on at once if an answer was kept **or a spec was put off in this settle** | All but Alerts. Otherwise three hangs at the front come due together for ever |
| An entry stays only if a question of its spec was withheld. Only future times count for the next start. Put off for Git's reasons only | SpaceX. A spec that left the board would start a process with every refresh |
| Time is also up when the clock went back, and a next try more than an hour ahead has come | SpaceX |
| `told` is merged in the transaction of `noteJudged`, as a list of reasons until the spec is judged | Three seats. Somebody reads while a settle runs |
| Told after a second failed try at least 5 minutes later, and only while the next try is ahead and the board can be read | All four |
| Spoken in `withUpkeepNotice` (`context`, `list`, and now `board`) and as a "done" line of the foreground tick. Not on stderr | Torvalds, Alerts. stderr of `context` is thrown away by the skill, and a line that is said once must not go there |
| A merge whose questions were withheld is left out of the look at releases. `contains` gets "unknown", and then the earlier reason stays | Three seats (`settle.ts:73-79`, `settle-live.ts:29`, `release-observe.ts:149`) |
| `UNREAD`, `OWED`, "no room" and "policy changed" are `waits`. A write that fails as a whole counts for its specs, unless origin was silent | Martin, Torvalds, SpaceX |
| Names: `sync/stuck-specs-rules.ts` and `sync/stuck-specs.ts` | Martin. "Stopped" is an outcome of a write already |
| A three-way look for a commit in `git-answers.ts` only | Torvalds. `hasCommit` has many callers |
| Tests: three hangs before a healthy spec, a line only after the second try, a withheld merge saves no release reason, the limit against a real child, `told` during a settle | All four |

## Not adopted, and why
- **Remember the first spec the clock refused and begin there** (SpaceX). A put-off counts as progress, so the next start gets past it. What is left are answers that can't be kept for more than a minute, in a cut clone. Accepted.
- **Split the reasons into kinds of "unknown"** (preflight). See above.
- **SIGKILL** for a child that ignores SIGTERM. SpaceX advises against it too, because of Git's lock files.

## Forks for you
None.
