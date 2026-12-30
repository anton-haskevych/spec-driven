# Phase 6: what the council changed (2026-12-30)

Three fresh readers: the whole use case, failure and recovery, notes and words and tests. All three found the design sound. Opinions only, nothing was run except one Git check of a note without a blank line. Paths are under `skills/spec/tools/`.

## Adopted

| Change to the plan | Why, checked in the code |
|---|---|
| The kind is compared before `land` and before `deliver`, and again before each tick. Not once `delivered` is the tip | After the last tick only `deliver` runs, and `bringLaneBack` would answer "not a lane" for ever |
| Text that begins like a commit gets `Seen: ` in front. Nothing is shortened | `LEADING_SHA` (`plan/docs/task-evidence.ts`) takes 7 to 40 characters, so "1240000 rows imported" reads as a commit |
| A commit with `Spec-State: parked` gives no evidence | its text is the question |
| A later note that counts settles earlier mistakes about the same task | a worker that corrected itself would be sent back all the same |
| A task that is done raises no problem, also when it moved | commits are read again against today's board |
| Evidence that is not ticked when the worker leaves goes into its last words | `handOver` keeps only the text of the last commit |
| The report's field is `saw`, not `seen` | `Seen`, `CloudSeen` and `TickSeen` mean the look at the board |
| Messages say what to write next, also for notes without a blank line before them | the old one says "in the last paragraph", where such a note already stands |

## Not adopted

- **Waiting when the late line can't be saved**: the next write to the same hub moves `carried`. When the hub is busy, that one fails too.
- **Asking the live board again inside `deliverPhase`**: a plan that can't be read has no own places, so it falls to `bringLaneBack`, which makes these checks and waits.
- **A setup phase that becomes a check between saving and sending a tick**: both close with evidence, and the next step compares again.

## For phase 7

- The worker's text should ask for two or three sentences. `finishedLine` cuts at 300 characters.
- It has to show the blank line before the notes, and that a question carries no evidence.
