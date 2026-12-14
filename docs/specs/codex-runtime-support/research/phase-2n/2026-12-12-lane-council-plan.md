# Phase 2n code council · 2026-12-12

The two adjacent notes and historical layers informed three parallel read-only reviews before implementation.

## Verdicts

|Question|git_council · Git reliability|layers_council · architecture and clean code|proof_council · evidence and tests|
|---|---|---|---|
|What hurts?|Changed tips hide prior attempts|Gate policy in the adapter|An author name and a list of gates prove too little|
|What changes?|Look up the exact destination first|Separate shared gate policy and confirmation|Check generated commits, tasks and both decisions|
|What bites?|Only changed refs have leases|The preview's HEAD pin expires on advance|The approval history anchor is exclusive|

## Adopted

|Amendment|Evidence|
|---|---|
|Require exact observed consent and preserve the original proposal and generated commit. Verify author on every generated merge. Preserve fast-forward history.|managed-lane-git.ts:78–94, board-invocation.ts:65–69|
|Map exact tasks from unchanged playbook to trusted argv, compare clean checkout and actual results at approval. Refuse arbitrary receipts.|playbook/gates.ts:8–16, historical lane-publication.ts:19–25|
|Reserve one stable lane attempt before push. Reconcile exact refs under the existing lease without rebuilding, retesting or resending. Verify prior approval from completed earlier turns.|active-capture.ts:409–437, phase-approval.ts:61–81|
|Exercise the dispatcher with missing proof, changed input, rejected checks and interrupted readback. Count sends and check unchanged claims.|publication-transport.ts:6–32|

## Not adopted, and why

No broader transaction guarantee. managed-lane-git.ts:97–110 leases only changed refs. Recheck the other refs immediately before sending and withhold confirmation on drift afterward. No forks.
