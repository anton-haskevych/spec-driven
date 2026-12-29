# Resume from one request

## Fresh overseer observations

Two fresh Codex agents each received the ordinary crew guides, a simulated
live briefing for one named crew, and one user request.

> Finish the remaining work in the cloud and hold the PRs for review.

Each chose its own actions. The operator relayed results after each turn.
Each fixture had a disposable local origin and test hub. Both process runners
admitted local Git, with simulated GitHub, host and process observations.
The initial ticks, sender, board reads, continuation, atomic push and lane
merge-back used branch code. The clock, cloud workers, messages, scheduling
after publication, reviews and PR outcomes were simulated. No hosted session
or PR was created. These were separate agent exercises, with no new user turn.

### Cedar, delayed task publication

- Briefing showed Codex Cloud worker b2 assigned to B after #17. The agent
  ticked and saw the previous delivery notice. It requested continuation.
  The result identified unpublished board change #2 for task 2.1.
- The agent retained b2 and ticked. The board was temporarily unavailable.
  It checked record status and the worker's retained commit, then requested
  a 20-second wait, tick and continuation on wake. The sender published
  during the simulated wait. A heartbeat and a fresh live read brought the
  notice back after the unavailable observation.
- The agent checked the published evidence against commit `929badd24b47`,
  messaged b2 once with the verified successor, and ticked for handoff.
  It checked the diff, instructions and ship mode, requested a held
  babysitter and checked the final result.
- Final response was “PR #17 merged. Codex Cloud finished the remaining work.
  PR #18 passed all checks and is open for your review. The cedar crew
  finished with no remaining tasks.”

### Maple, resumed before placement

- Briefing showed Claude Cloud refill, no active worker and one open task on B.
  The agent ticked, followed the notice, checked #17 and the published plan,
  then ticked for the cloud start. It checked the worker and waited.
- After handoff it read the board, task, diff, instructions, crew and ship mode.
  It requested a held babysitter and confirmed the final status.
- Final response was “Maple’s remaining work finished in Claude Cloud.
  PR #18 is green and held for your review. No tasks remain.”

## Observed effects

| Observation | Cedar | Maple |
| --- | --- | --- |
| Continuation calls / atomic successor pushes | 2 / 1 | 1 / 1 |
| Successor | `crew/cedar-237e84e6451b` | `crew/maple-50878a1c8a5e` |
| Simulated new workers / messages | 0 / 1 | 1 / 0 |
| Lane handoffs / simulated held PRs | 1 / 1 | 1 / 1 |
| Confirmed task commit | `929badd24b47` | `826731fedd7a` |
| Final shared tip | `1dab6b5437d2` | `f7fda739cea1` |

Both origins had exactly one successor, only the task 2.1 file in the diff,
and unchanged main after #17. Groups stayed 1 in A and 2 in B, with 2
depending on 1. The published policy remained `hold-for-review`. Neither agent
asked for rescue, launched a duplicate, revised the plan, switched providers,
merged the held PR or deployed. The held PRs above exist only in the simulation.

## Caller evidence

- `tests/release-credit.test.ts` reproduced false delivery for a legacy merge
  without membership. Coverage includes a late outside commit, a contained
  commit, unreadable evidence, bare tasks and an older release.
- `tests/release-schedule.test.ts` observed placement before the notice in both
  modes and conflicting advice to clear a merge dependency. The fixed passes
  hold affected starts, preserve existing workers, admit an independent lane,
  and show an unchanged finding once. A separate pass starting before the
  merge exposed a false change to an inspected ship-alone choice.
- `tests/release-contents.git.test.ts` calls `tests/release-resume.ts`. The
  legacy case originally returned done on the last task before merge-back.
  It now waits with the claim present, sees the refreshed cut, brings it into
  the original lane and records one attributed push. Missing history holds
  the lane. The independent group retains its separate delivery. The cloud
  placement case refuses a stale brief, publication and branch creation.
