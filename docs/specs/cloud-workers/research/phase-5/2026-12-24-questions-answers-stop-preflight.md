---
date: 2026-12-24
phase: 5
slug: questions-answers-stop
---

# Phase 5: what the code says, and the working plan

Paths under `skills/spec/tools/`. Written before any code, from `actions/tick.ts` → `carry-cloud.ts` → `cloud-step.ts`, `message.ts`, the observer, the
launch, the picker and the hub.

## Findings that change the plan

1. **A lost message restarts the silence clock for ever.** `isQuiet` counts from `sentAt`, and `afterLostMessage` lets the same thing be said again. A dead session whose
   "done" came back is written to every 45 minutes and never closed (`cloud-observer.ts` → `waitsForUs` even calls it running).
2. **Refused and lost messages leave a gap in the numbers**, and the rules tell the worker to ask what the missing one said. So a refused send parks a worker for nothing.
3. **An answer that arrives between carrying and the board read wakes nobody.** `tick.ts` carries first. The look then saves the board with the answer in it.
4. **The board takes one open question per phase** (`questions/plans.ts`) and none about a phase whose tasks are all ticked. A worker that asks again, or asks after its last task, needs both.
5. **The first open task decides whether a question is an approval** (`nextGateTask`). A gate that the project passes, or that was approved, stays open on the board while a cloud worker goes on. Its next
   ordinary question would become a second approval of that gate.
6. **The crew's own question is printed once, by whoever asks it.** When that is the background tick, the overseer never reads its text in a tick. Nothing sends its answer either.
7. **`cloudWorkersFor` leaves out a worker that is still starting**, so a stop at that moment would end as "never came", and the crew would start the phase here.
8. **A start that never came is `withdrawn`**, and `closedWork.again` looks past those. After a move it would start in the cloud again every 15 minutes.
9. **Never pushed anything, but started:** `nextCloudStep` returns before it looks at time. Such a worker is never closed.
10. **The picker counts free places of the crew** (`crew-board.ts`, `slots`). A move to the cloud needs none.
11. **`cloudNews` only speaks after a new round.** The end of the five minutes is a matter of the clock.

## The working plan

**The row** (`rules/cloud-run.ts`, moved out of `crews.ts`):

- `asked: { sha, question: { board: id } | { crew: number }, answer?: { number, arrived? } }`
- `nudgedAt`, `lostAt` (when the last message that got lost was sent), `heard` (the highest confirmed number)
- `closing: { by, why: "stopped" | "back" | "silent" | "never came" }`
- `goesOn` on a worker here: `{ in: "cloud", notes }`, a column of its own, schema 16

**Steps of `nextCloudStep`**, first match wins: land · deliver · closing due → hand over · closing → nothing · overdue → close as silent · asked something new → ask · answered and not
confirmed → answer · unsaid → turn back · quiet → nudge.

- **Quiet:** 45 minutes from the last push or message to the last round that read the branch, with the same tip as origin has now, and nobody here owes the worker something.
- **One second chance.** A message that got lost is followed by one more, and that one is the nudge: a second try of the answer, the same thing told again, or "are you there?". 30 minutes
  after it without a push: closed. So nothing repeats for ever.
- **The limit is known to be used up:** no nudge, no second try, no closing, and an earlier nudge counts for nothing.

**Ask:** gates that are approved, or that `crew.self-approve` names, are ticked first while they are the next open task. Then the question goes on the board as the worker's (`Recommended:` becomes the
recommendation). An open one of the same worker gets the new text. With all tasks ticked the crew's own question takes it.

**Answer:** from the board or the crew's question, sent through `tell` with the row. While it is out, nobody else writes to the worker. The tick says that somebody should look again when an answer is there and not sent.

**Stop and back:** `closing` is saved first, whoever asks, and drops an open message. Then "push and stop" goes out if it can. Five minutes later any tick hands over. `stopped` ends with `stoodDown`.

**Move:** `crew launch --cloud` on a phase with a crew's worker here checks what speaks against the cloud, stops older plugins, saves `goesOn` and tells the worker (Codex by message, Claude by the overseer's
SendMessage). The tick that finds it ended offers the phase only to the cloud, before anything that needs a slot. The wish ends with a start that was really sent.

**Summary after sleep:** the overseer's own tick knows when it last heard something. After more than 45 minutes it begins with one line about the cloud workers, and `oversee-crew.md` says to give one message.

## Tests

`cloud-step.test.ts` for the order, `cloud-times` for silence, stories and random orders in the simulator (asks, answers, stops, moves, silence; `settle` goes away), one real-Git test through `cloud-carry.ts` for the
question on the board and its answer, and the commands through `crew-in-hub.ts`.
