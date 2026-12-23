---
kind: decision
applies-to: [phase 3a+, load-bearing]
created: 2026-12-22T20:30:07-08:00
---

# The next branch knows what the last PR shipped

A squash leaves the shipped commits outside main. A lane that holds some of them would merge main against a base from before the release. That conflicts, or it silently brings back code the release had removed. So `crew continue` starts the new branch at a **join commit** (`crew/join-release.ts`): main's content, with main and the shipped head as parents. After a merge commit it starts at main.

- **`cutFrom` can be a commit that isn't on main.** What the branch holds is counted from it (`crew/read-release-contents.ts`), or the join reads as somebody's change.
- **Nobody resets or force-pushes a lane.** Resetting at placement was planned and dropped: it misses half-built lanes, strands another clone's unpushed worker, and runs before the reservation is bound.
- **Continuing reads no claims and no assignments.** It touches no lane, so they had nothing to protect, and one stray claim left the spec stuck. Lanes with their own work are only named.
- **Cost:** shipped commits show in the next PR's commit list and in GitHub's default squash message. Where PRs are rebase-merged on GitHub, the next one would replay them and likely be refused. That case is untested.
