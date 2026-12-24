# Phase 4: council on the plan (2026-12-24)

Scope: a launch that takes a phase for somebody on another machine, and a host that can only be watched through Git. Council: a flight-software engineer (dying
anywhere, stale time), Robert C. Martin (layers, names, owns the whole use case), Kent Beck (tests, needless parts), a Git, SQLite and terminal maintainer.
All read the code first. All call the design sound, and nobody found a way to a phase that is built twice.

## Adopted

| What changes | Why |
|---|---|
| The look saves for each cloud worker the tip that carrying really read. Without one, its `base` counts. Compared only with a round that began after the look | all four. "The tip before the tick" strands a first push that already says "done": carrying passes over a start without an answer, and nobody pushes again |
| A message number is never given back | three. The worker confirms a number it knows and skips the text |
| No action of its own. `crew/actions/launch-cloud.ts` holds the order of the steps as `place` and `request` of the launch that exists | Beck. Nobody else could go on from the states in between: another process only waits or withdraws |
| Tips of cloud branches are asked for in a round, their commits are not fetched there | Git, tried: one commit that can't be had fails the whole batch, and every session's board stays old |
| They get a table of their own, `cloud_tips`, not a column on `branches` | mine. `shared.tips` hands every tip in `branches` to Git, and these commits are not here |
| A failed read of the cloud branches fails the round | Martin. Else a running worker looks absent |
| Deadlines (15 and 45 minutes) wake the wait once a round began after them. They don't count as "unanswered" | Flight. The coordinator would tick all the time |
| One builder for "what was pushed", for the tick, the watch and the claims | Martin. Two answers about one worker would end every wait at once |
| A PR in review or merged refuses the launch | Git |
| The first cloud launch leaves `min_writer_since` alone | Git. The old move names workers by it |
| The joined host writes to `cloud.session`, not to the crew's id. A first commit without an id is allowed | Martin |
| A launch that withdraws leaves its claim attempt as not wanted | Flight |
| The end of the terminal's output is only matched with what follows the id | Git, tried: the id was cut in half between two chunks |
| A start that never came is always told | all. The tick hid the line when it started the phase again in the same pass |

## Not adopted, and why

- **Actions by place in a record** (Martin). There is one action now. `place` and `request` choose by the row.
- **No care for a new hub with cloud rows** (Beck). The next launch repairs it, but until then an older plugin frees a running worker's phase. It is one query.
- **Moving `CloudRun` out of `crews.ts`** (Martin). It stays under the cap in this phase. Phase 5 adds fields and should.
- **The overseer starts a start that never came again** (`technical.md`). The crew's next tick would be faster anyway. It goes on here, like after silence.

## A fresh reader of the finished diff

No way to a double build, a leaked claim or a difference without `--cloud`. Three findings, all true and fixed with a test:

- A send that Claude refused gave its number back. If it had arrived, the next text would have been skipped.
- Carrying can be ahead of the last round. A confirmation that came with that commit was then noticed only after 45 minutes.
- A branch that could not be read woke the crew after every round.

Found on the way: a refused message was reported as "has the message and works again", for every host, since before this phase.
