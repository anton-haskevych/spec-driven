# Phase 10 claim and placement trace

Paths under skills/spec/tools at 0268247d.

Seed 448840156 failed after 288 tests and shrank 71 times to the nine events in the phase. Seed 503005978 passed its 300 carrying orders on the prepared lane.

The caller in tests/simulator/crews.test.ts:10-13 runs play.ts:13-26. events.ts:146-154 opens a conversation. In computer.ts:185-195 the takeover pauses after checking the running worker and before pushing. While it waits, codex-t1 dies with edits and the tick starts codex-t4 on alpha 2. The lease can now succeed because the phase is unclaimed. fake-hosts.ts:202-209 counts own5 as working before the swap. The original worker has ended, so enter refuses the occupied place. calm.ts:16-35 drains the jobs and checks.ts:23-38 reports two sessions. Calling takeClaim later repeats the old comparison.

Production commands/take-claim.ts:49-69,85-92 recomputes ownership on every call. commands/crew/phase-places.ts:31-70 scopes the worker comparison to one request, checks liveness for a swap and marks the admitted row claimed. Compare those paths on an isolated fake remote. Check the gap after push, changed worker, loss, retry and late callback separately.
