# Phase 10 persona council on the plan (2026-12-29)

Scope covers disputed Git and launch results through restart and takeover.
The architecture reviewer traced ownership and dependency direction.
The Git reviewer checked crash windows, maintainability and conflicting writes.
The simulator reviewer checked clean code, independent observations and test quality.
All three reviewed the source before the neighboring recon and preflight notes. Read only.

## Verdicts

| Question | Architecture | Git | Simulator |
| --- | --- | --- | --- |
| Who interprets a reply? | One parser, local proof | Keep atomic evidence | Inject through the real port |
| What survives a refusal? | Batch and order | Claim and reason | Check another wake |
| What follows a lost answer? | Finish checkout once | Prove ancestry and ownership | Count raw writes |

## Adopted

| Change | Evidence |
| --- | --- |
| Keep atomic sibling checks and equality rules. Remove the broad bang and local hook tests in favor of one reply classifier. | Git and architecture, core/remote-push.ts:31–69 and publish/push.ts:129 |
| Keep a denial distinct from an ordinary hold. Recheck sender authority after refresh. Preserve the batch until evidence changes, letting independent work proceed. | All, record/next-group.ts:45–86 and sync/give-back.ts:47–58 |
| Check authority between asynchronous worker effects and before overdue handover. Preserve explicit stops and permit active workers to finish while paused. | Git and architecture, crew/actions/carry-cloud.ts:175–209 and deliver-cloud.ts:60–66 |
| Check the destination again for the snapshot. Preserve the lane on divergence. Recognize the exact local merge on restart and retain uncertain proposals on missing or rewritten history. | All, publish/merge-back.ts:62, publish/publish.ts:51 and publish/save-send.ts:46 |
| Use independent ancestry and raw counts after process loss, takeover and a peer write. Exercise both hosts and reuse the receipt fixtures. | Simulator, tests/simulator/cloud-ports.ts:89, cloud-world.ts:183 and tests/revision-publication.test.ts:58 |

## Not adopted, and why

* A normal judged board hold alone would allow early release under sync/give-back.ts:50. Keep the reason and destination version distinct from a release hold.
* Use actual Git ancestry for the snapshot race instead of teaching tests/branch-pushes.test.ts:30 a second commit graph. The existing tests/publish-merge-back.git.test.ts:174 fixture runs the production caller.
* Do not disable all overdue handoffs. The explicit stop contract at crew/actions/carry-cloud.ts:114 protects work left on a branch.
