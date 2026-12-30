# Phase 6 persona council on observation (2026-12-29)

Scope covers plan and crew inspection through both hosts. Three independent read-only reviewers used the source, phase, recon and preflight.
The architect traced dependency direction and the complete workflow.
The data reviewer checked domain ownership and maintainability.
The host reviewer checked clean code, side effects and missing tests.

## Verdicts

| Question | Architect | Data | Host |
| --- | --- | --- | --- |
| What can inspect? | Separate settlement from starts | Use pinned facts | Preserve host identity |
| What might still write? | Direct routing | Pending state can change | Both dispatch levels |
| What can change the pick? | Loss of review | Missing incoming waits | Changed question targets |

## Adopted

| Change | Evidence checked at the assigned base |
| --- | --- |
| Share direct parsing across both hosts and guard apply. Use one refresh with writes disabled for read commands. Test both spellings. | All three found runtime/write-guard.ts:38 misses plan at index 4 in commands/crew/direct-crew.ts:54. sync/keep-current.ts:155–163 controls settlement and sender. |
| Keep uncertain launch recovery, separate placement, retain end measurement, defer host construction with stable instances. | Architect and host, crew/actions/launch.ts:31–39, commands/crew/check-worker.ts:29 and crew/worker-ports.ts:118. |
| Preserve checkout precedence, published evidence and fallback. Share plans with ready order and keep ranking, overlap and incoming same-files-as. Narrow expansion independently of complete cache writes. | Data and architect, mainline/main-documents.ts:38, phases/review-refs.ts:6, board/rank.ts:27 and commands/ready.ts:38. |
| Use observed review status and question targets, hold on pending published evidence, separate rendering. | Data and host, board/lanes.ts:141, commands/crew/tick-ports.ts:52, plan/read-plans.ts:86. |

## Not adopted, and why

* Changing revision equality or replay authority here would overlap phase 3. The checkout still compares the complete preview at plan/revision/save.ts:109. A changed pending count can require a fresh preview. Retain the write check and remove the preview drain in commands/plan.ts:46.
* A single snapshot cannot replace the live authority check for apply. Preserve the origin claim check in plan/revision/assignments.ts:28.
