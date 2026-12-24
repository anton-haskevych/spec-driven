---
date: 2026-12-24
phase: 5
slug: questions-answers-stop
---

# Phase 5: what the council changed

Scope: rules over one row, two processes at once, and what a person reads. Four seats, each read the code before the plan: failure modes (and the whole design), boundaries and
simplicity, tests and the simulator, the overseer with the person behind it. It corrects the plan in the note beside this one.

## Adopted

1. **The row keeps less.** `answer.arrived`, `heard` and `lostAt` follow from the commits: a message was lost when none is open and fewer are confirmed than were sent. `nudgedAt` stays, as
   `secondChanceAt`. The deadline is `cloud.leaves`, because `closing` on the same row means something else.
2. **A question has no lasting id.** An unsent one is planned again when it is sent and can take another number, or be dropped. The row keeps `{ sha, askedAt }`, saved before the board, and the question is
   found by who asked and when. Not there: ask again.
3. **A cloud question is an approval only when it names the gate's task.** Otherwise "no, hide them" would approve the gate that happens to be next.
4. **An answer that waits goes out before the next question.** Then nothing a person said is dropped.
5. **`end` adds `stoodDown` for a stop.** What is measured in the folder knows nothing of it.
6. **A stop needs a tick, and a crew without an overseer has none.** Then the command brings the work home and closes at once: nobody could tell the worker to stop anyway. Said again after its five minutes it
   does the same.
7. **The wish to move is never cleared.** It holds until a newer cloud row of the phase was really sent. The picker refuses it beside `stoodDown`, for every crew.
8. **A folder that is gone** made a cloud worker unendable. It is made again before its work is carried.
9. **Lines that only a background tick wrote were lost**: they are kept until the overseer's own tick. An end in the cloud wakes the overseer.
10. **`crew give-up` was printed for a quiet cloud worker** ("two sessions may write in one folder"). It would now stop the phase for good.
11. **Simulator:** `settle` goes. The model worker skips a known number and asks about a gap. A phase that was stopped or moved is judged by the real `closedWork`. Messages go by session id.

## Decided here

- **After a move, a cloud start that came to nothing holds the phase** and the overseer is told. Task 5.6 says "never here", and trying again there costs a session each time. A plain `--cloud` launch that never came
  still goes on here (`decision-a-start-that-never-came-goes-on-here.md`).
- **A gap in the numbers is explained by the message after it**, so nobody parks for one that was refused or lost.

## Not adopted

- *A pass of the coordinator only for stops*: see 6, the command can do it.
- *No reason on a silent close*: the line that a person reads needs it, so `leaves.why` has "silent" too.
