---
from: the overload of 2026-12-31 (PR #224)
created: 2026-12-31T21:13:55-08:00
---

# work-follows-changes — Seed

## Why it branched
About 30 settle processes ran side by side and the Mac reached load 187. PR #224 stopped the pile-up with a lease and a memo. It did not change why a settle is expensive.

## In the user's words
> "Sometimes it's just a cover-up for a bad design in the first place." (Anton, 2026-12-31)
> "how do you prevent it from happening again? Be overly ambitious: how do we solve it once and for all and gain a 100x improvement for it?" (Anton, 2026-12-31)

## The cause
Cost grows with the size of the board, how often we look and how many sessions run. It should grow with what changed.
1. **Everything is compared each time.** Every new read of the PRs compares all specs, also when nothing changed.
2. **Slow facts are gathered inside the retry.** `landOnRef` plans again at every new tip, and the plan asks Git. When planning takes longer than the time between two writes, nobody finishes. This is a livelock, and more processes make it worse.
3. **One process per question.** A whole history can be read once instead.
4. **A release can make old work due at once.** 2.140.0 changed what proves a merge, and 73 old merges became due for every process together.

## Decided (recommended, unconfirmed)
- A change puts its spec in a queue in the hub, and the settle takes only those. Rejected: a longer interval, which only hides the cost.
- One process per computer does background work. Others set a mark that there is work. Rejected: each session starting its own.
- Git facts are gathered before the write. The retry only compares and applies them.
- Answers between two commits never change, so they are stored in the hub once. Nothing that can change is cached.
- A rule change works off old data in small batches, at low priority.
- Limits that fail: a test counts Git processes on a board of real size with a backlog, and a background job that passes its time limit stops and says so in the hub.

## Evidence (this Mac, 156 specs, about 80,000 commits)
- One comparison with the backlog: 1,916 Git processes, 563 different questions, 73 merges found.
- The same after the backlog landed: 20 processes, 0.36 s, 0 merges found. Nothing had changed, so the target is 0.
- All history read once: 0.2 s quiet, 4 to 6 s under load. 120 sampled answers from it matched Git.
- A shallow clone can't use the commit graph. One ancestry check took 1.2 s before the full fetch and about 0.04 s after it.
- `sync/keep-current.ts` (settleSoon), `core/land-on-ref.ts` (landAttempt), `plan/record-seen-prs.ts`, `plan/merge-proof.ts`

## Open questions
- Does the queue belong to local-first-commands as a phase, or is it its own spec?
- Which other background jobs plan inside the retry?
