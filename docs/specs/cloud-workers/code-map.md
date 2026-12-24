# Code Map: Cloud Workers

## Introduced by this spec

| File | Role | Phase |
|------|------|-------|
| `skills/spec/tools/crew/host-traits.ts` | what differs by the place a worker runs, one row per place | 1 |
| `skills/spec/tools/crew/rules/claim-holder.ts` | who holds a claim and whether that is over, for the crews and the simulator | 1 |
| `skills/spec/tools/tests/simulator/cloud.ts` | a cloud worker in the simulator, for stories | 1 |
| `skills/spec/tools/crew/rules/cloud-report.ts` | commits to tasks, state and problems, pure | 2 |
| `skills/spec/tools/crew/read-cloud-branch.ts` | runs git for the reader | 2 |
| `skills/spec/tools/crew/cloud-brief.ts` | what a cloud worker is told | 3 |
| `skills/spec/tools/runtime/claude/cloud-host.ts` | starts a cloud session and writes to one, nothing else | 4 |
| `skills/spec/tools/core/run-in-terminal.ts` | runs a program that wants a terminal | 4 |
| `skills/spec/tools/crew/cloud-observer.ts` | the other half of the host: answers from the report | 4 |
| `skills/spec/tools/crew/rules/cloud-times.ts` | 15 and 45 minutes, and what is news for the wait | 4 |
| `skills/spec/tools/crew/cloud-sight.ts`, `skills/spec/tools/sync/cloud-tips.ts` | what this computer saw of a cloud branch | 4 |
| `skills/spec/tools/crew/actions/launch-cloud.ts` | the order: folder, board, claim, branches, brief | 4 |
| `skills/spec/tools/crew/claim-for-worker.ts` | the claim, taken in the worker's name | 4 |
| `skills/spec/tools/commands/crew/cloud-objection.ts`, `launch-in-cloud.ts`, `cloud-steps.ts`, `in-its-name.ts` | refusals, the command's cloud half, its Git, and who writes | 4 |
| `skills/spec/tools/crew/cloud-standing.ts`, `skills/spec/tools/board/cloud-rows.ts` | what people see | 4 |
| `skills/spec/tools/runtime/claude/weekly-limit.ts` | reads Claude's own cache of the weekly limit | 4 |
| `skills/spec/tools/crew/rules/cloud-step.ts` | the next step for a cloud worker, pure | 4a |
| `skills/spec/tools/crew/rules/cloud-run.ts` | what the row of a cloud worker keeps | 5 |
| `skills/spec/tools/crew/rules/cloud-question.ts` | question and recommendation, and which gates it is past | 5 |
| `skills/spec/tools/crew/actions/talk-to-cloud.ts` | asks, answers, nudges, gives back | 5 |
| `skills/spec/tools/crew/actions/leave-cloud.ts`, `skills/spec/tools/commands/crew/leave-cloud-worker.ts` | stop and bring back | 5 |
| `skills/spec/tools/commands/crew/other-place.ts` | a launch that names the other place: move, bring back, stay | 5 |
| `skills/spec/tools/commands/crew/cloud-moves.ts` | starts moved phases there, before anything that needs a slot | 5 |
| `skills/spec/tools/commands/crew/cloud-board.ts` | what is written on the board for a cloud worker | 5 |
| `skills/spec/tools/commands/crew/away-summary.ts` | one summary after sleep | 5 |
| `skills/spec/tools/tests/simulator/cloud-talk.ts` | what cloud workers asked, and what one makes of its messages | 5 |
| `skills/spec/tools/crew/actions/carry-cloud.ts` | ticks, questions and the phase branch | 4a |
| `skills/spec/tools/crew/actions/deliver-cloud.ts` | doctor, publish or merge back, after a checked "done" | 4a |
| `skills/spec/tools/crew/land-cloud.ts` | puts a cloud commit on the phase branch and in its folder, by ancestry | 4a |
| `skills/spec/tools/crew/deliver-lane.ts` | doctor, merge back or publish for a phase, with typed answers | 4a |
| `skills/spec/tools/commands/crew/cloud-ports.ts` | the crew's real ports; writes in the worker's name | 4a |
| `skills/spec/tools/tests/simulator/cloud-world.ts`, `cloud-ports.ts`, `cloud-events.ts` | what a cloud worker pushed and what can go wrong with it, in random orders | 4a |
| `skills/spec/tools/tests/cloud-carry.ts` | a crew with cloud workers in a real repository | 4a |
| `skills/spec/tools/plan/lane-delivery.ts` | how a lane gets to the shared branch, typed, for the command and the crew | 4a |
| `skills/spec/tools/doctor/check.ts` | what the doctor found, typed | 4a |
| `skills/spec/tools/crew/rules/cloud-places.ts` | cloud, here or nowhere yet, and why a phase stays here, pure | 7 |
| `skills/spec/tools/commands/crew/cloud-filling.ts` | the room there, the 90%, and the lines about them | 7 |
| `skills/spec/tools/tests/simulator/filling.ts`, `filling-choices.ts` | crews that fill the cloud, in random orders | 7 |

## Existing files touched

| File | Why we care | Ledger |
|------|-------------|--------|
| `skills/spec/tools/crew/rules/crews.ts` | the worker row gains `cloud`; `isSession` links claim and worker | `decision-one-id-for-worker-and-claim.md` |
| `skills/spec/tools/crew/rules/slots.ts` | `freeSlots` counts workers without a slot too | |
| `skills/spec/tools/crew/rules/worker-life.ts` | the one lifecycle; `arrived` overwrites the session id today | `decision-only-we-end-a-cloud-worker.md` |
| `skills/spec/tools/crew/actions/launch.ts` | its steps are shared, it stays as it is | |
| `skills/spec/tools/crew/closed-work.ts` | starts unfinished phases again, first in line | |
| `skills/spec/tools/commands/crew/start-check.ts` | refuses any claimed phase, also one we claimed | |
| `skills/spec/tools/crew/settle-ended.ts` | frees claims whose worker it can't find | `decision-one-id-for-worker-and-claim.md` |
| `skills/spec/tools/crew/claimant.ts` | invents a local Claude worker for a claim without a row | |
| `skills/spec/tools/crew/claim-evidence.ts`, `skills/spec/tools/claims/live.ts`, `skills/spec/tools/claims/snapshot-status.ts` | judge a claim by Claude's session list today | |
| `skills/spec/tools/runtime/identity.ts` | owns the id prefixes | |
| `skills/spec/tools/crew/actions/tick.ts` | looks after workers, settles, then chooses: carrying comes first | |
| `skills/spec/tools/crew/actions/close.ts` | `watchLeft` brings a worker back that runs again | `decision-only-we-end-a-cloud-worker.md` |
| `skills/spec/tools/crew/worker-ports.ts` | picks the host; treats "not Claude" as Codex today | |
| `skills/spec/tools/crew/wait-shared.ts` | compares claims, board and reviews. Pushes of cloud workers are compared in `watch-crew.ts` | |
| `skills/spec/tools/sync/keep-current.ts` | a round reads the checked-out branches and those of cloud workers | |
| `skills/spec/tools/runtime/worker-host.ts` | the interface the hosts fill | |
| `skills/spec/tools/runtime/liveness.ts` | silence must be unknown, never ended | |
| `skills/spec/tools/context/phase-block.ts`, `skills/spec/tools/context/ledger-block.ts` | the parts of the cloud brief | |
| `skills/spec/tools/publish/push.ts` | asks before it moves a branch in review | |
| `skills/spec/tools/crew/rules/cloud-arrivals.ts`, `skills/spec/tools/commands/crew/known-limit.ts` | whether machines there come up, and asking for the weekly limit | |
| `skills/spec/tools/crew/run-notes.ts` | the crew's own questions: the board takes none about a finished phase | |
| `skills/spec/tools/publish/branch-rules.ts` | a PR in review or merged keeps commits back | |
| `skills/spec/tools/plan/record-tick.ts` | ticks HEAD of a folder today | |
| `skills/spec/tools/commands/crew/launch-request.ts` | where `--cloud` is read | |
| `skills/spec/tools/commands/crew/message-worker.ts` | refuses a running Claude worker today | |
| `skills/spec/tools/hub/schema.ts`, `skills/spec/tools/hub/change.ts` | the column, and stopping older plugins | |
| `skills/spec/tools/tests/simulator/computer.ts` | releases claims through `claim-holder.ts` since phase 1 | |
| `skills/spec/tools/tests/host-decisions.test.ts` | refuses decisions that guess where a worker runs | |
| `skills/spec/tools/crew/cloud-brief.ts`, `skills/spec/cloud-worker.md` | the one text a cloud worker gets, and the rules in it | |
| `skills/spec/oversee-crew.md`, `skills/spec/execute.md` | instructions for both sides | |

## External references

- CRM repo spec `team-cloud-setup`: uses the released plugin for CRM's own cloud runs. Nothing here waits for it
