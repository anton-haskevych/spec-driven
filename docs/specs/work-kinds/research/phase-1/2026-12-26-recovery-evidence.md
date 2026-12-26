# Phase 1 recovery evidence

The assigned base was 584250f1. The full skills tree at d5fd2e55 matched e836a937bf440f9b5bbbd50c0dc0c38d08f60530 before follow-up corrections and the one-board merge. Source commits are identified in the recovery commits. The split delta was taken across both 9040c46f and 70a26cfc, which excludes the generated hub.

## Sender replay

From the repository root, the second-sender case in delayed-ticks.test.ts used the current phase command on a fake origin and an independent queued sender. In disposable copies, only the sender and sender ports imports pointed to each pinned source. Each direction checked the saved conversion, untouched task and question, unrelated beta tick, retention and empty outgoing queue.

| Sender | Setup to code | Code to setup | Assertions |
|---|---|---|---|
| 93c3d22c | Evidence lost | Evidence lost | 12 confirming the limitation |
| d9217c37, phase 8 only | Evidence retained | Evidence retained | 12 passed |

The five recovery files matched phase 8 at f3f90210. The shared-hub case also used the actual d9217c37 sender against the new set, split and move queue. All eight assertions passed. It left the tip unchanged and the current sender applied the three edits in order with layout 7. A competing tick used to change the split selection from 1.2 to 1.3. Queuing the ID preserves 1.2.

The release owner ships phase 8 first. Older offline senders must update or drain pending work before conversion. A uses layout 7. B must rebase and take the next available layout. No live data was used.

## Main integration

At 459aa21f, one-board moved creation to plan/new-spec.ts and added migration of open linear waits. Its previous open phase could be unrelated setup. The golden migration case exercises open setup and a completed intermediate build, both with and without earlier open code. Both paths share the readiness filter. Existing export markers, join refusals, history checks and banner confirmation remain in place.
