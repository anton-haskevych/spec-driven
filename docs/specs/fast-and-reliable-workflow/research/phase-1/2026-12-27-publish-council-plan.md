# Phase 1 publication council (2026-12-27)

Scope is named publication from mixed main. The architecture reviewer traced ownership across commands and layers. The Git maintainer checked ancestry, conflicts and code smells. The reliability reviewer checked clean code, recovery and tests. Inputs were the adjacent recon and preflight notes, technical plan, phase and source. Opinions only.

## Verdicts

| Question | Architecture | Git | Reliability |
|---|---|---|---|
| Capture | Once before either refresh | Normalize from Git root | Reuse for both finish rounds |
| Isolation | Keep original scope through conflict | Prove linear history or isolate | Keep feature exemptions separate |
| Recovery | Credit original attempt | Include reverted paths | Couple receipt and credit |

## Adopted

| Decision | Reason |
|---|---|
| Share a pinned request from dispatch or cold finish through send. Reread live facts on close. | Architecture and reliability, close/finish.ts:34-42. Exercise same-plan advancement during refresh. |
| Use literal paths and modes. Use the direct path only on proven linear history. | Git, workspaces/changes.ts:99-103 omits merges and loses exact names. Test reverted unrelated history. |
| Keep scope through conflict and further rounds. Build one-parent proposals from validated resolution trees. | Architecture and Git, publish/resolve-docs.ts:81-93 otherwise recaptures. |
| Persist per-path local and remote evidence with credit from the pending proposal, including foreign adoption. | All reviewers, publish/save-send.ts:36-64. Exercise failed readback with a peer edit. |
| Include paths with receipts even when absent from the net diff, checking ancestry and dirty paths separately. | Git and reliability, publish/snapshot.ts:97-106 misses a revert or later deletion. Test committed deletion. |

## Not adopted, and why

None. No forks.
