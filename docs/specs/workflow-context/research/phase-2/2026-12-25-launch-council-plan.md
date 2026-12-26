# Phase 2 council on launch responsibilities

Scope covers first messages, review evidence and continuity across hosts.
Architecture traced dependency direction and responsibility from launch to report.
Test engineering checked observable evidence and fixture gaps.
Crew recovery checked continuity, wording and maintainability.
Inputs were the source callers, phase 2 entry, recon and preflight. All three reviewers returned opinions only.

## Verdicts

| Question | Architecture | Test engineering | Crew recovery |
| --- | --- | --- | --- |
| Who owns review? | One sender and a lead with fresh inputs | Keep rotation neutral | Distinguish missing from pending |
| What does the sitter get? | No inferred authority | Check real bodies and resume | Preserve the right clock and prefix |
| Proceed? | Fix first | Amend recovery | Amend recovery and rotation |

## Adopted

| Decision | Evidence |
| --- | --- |
| Give firstMessage the review role, leave chatMessage alone. Centralize sender instructions for all rows. | All three, launch/open-chat.ts:33–43 and crew/start-request.ts:39–44 |
| Keep detailed procedure in review.md. Refresh affected table, graph and plan inputs after council edits. Scope the commit. Check actual role paths and credits, empty reports versus explicit clean verdicts, and publication independently. | Architecture and testing, review.md:29–54,67,270,353 and tests/codex-review.test.ts:25 |
| Split renderBrief by target. Test the actual file and inline prompt with and without hold. Preserve historical fields. An approved launch can differ from settings. | All three, crew/prepare-worker.ts:71–76, oversee-crew.md:198 |
| Exercise messageWorker through the crew fixture. Preserve the waking prefix. Distinguish recovery with the original claim and timeline from §4 after explicit release. Keep the owner supervising until transfer. | Testing and recovery, commands/crew/message-worker.ts:91–94, babysit.md §4 and oversee-crew.md §6 |

## Not adopted, and why

Do not require the live council to change a particular phase table row. That would coach the run. Introduce a real discrepancy in the disposable project and inspect what reached the specialists. Leave readiness alone even if a partial review counts on the board (board/lanes.ts:118–123).
