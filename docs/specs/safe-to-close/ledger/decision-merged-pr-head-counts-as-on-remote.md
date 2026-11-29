---
kind: decision
applies-to: [phase 2+]
created: 2026-11-28T20:44:03-08:00
---

# A merged PR's head is one more "already on the remote" point, not a rule that skips facts

close-check counts unpushed commits as `rev-list HEAD --not origin/<default> [origin/<branch> if this run fetched it]
[the lane's spec branch] [a merged PR's headRefOid]`. A squash merge with the remote branch deleted is then safe with
no special case, while docs committed after the merge still block.

Rejected (council 2026-11-28, `research/phase-2/`): "a merged PR at HEAD short-circuits the unpushed and pending-docs
facts" — it said "you can close" when a send after the merge was refused. Also: `--not --remotes` trusts a stale
tracking ref and a sibling branch's ref; only this run's fetch says the branch is on origin. `pendingSpecDocs` drops
files whose content main already holds, so a squash-merged branch has no pending docs and publish-docs agrees.
