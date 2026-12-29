# Phase 6 recovery council

Scope covers the missing preview and startup changes at 19ba7e23 with main through de54cbae.
An architecture reviewer traced the complete workflow and dependency direction.
A domain reviewer checked recommendation correctness and maintainability.
A startup reviewer checked host compatibility, unnecessary initialization and test gaps.
All three read source independently before the [recon](2026-12-29-observation-recon.md) and [preflight](2026-12-29-recovery-preflight.md).

## Verdicts

| Question | Architecture | Domain | Startup |
| --- | --- | --- | --- |
| What drives a prediction? | One observed board | Explicit review, questions and pending evidence | Read intent before opening crews |
| What can a caller miss? | Indirect launch import | Last question moved away | Eager host factories and old file measurement |

## Adopted

| Change | Evidence |
| --- | --- |
| Traverse the actual preview graph, isolate the worker observer and leave start lookup with execution. | All three identified crew/worker-ports.ts:9,93 loading the launch action. The import trace also reaches start-session. |
| Compare real show and revision, including conflicting local review evidence. Distinguish missing questions from an empty replacement. Keep the full pending snapshot for prediction. | Domain and architecture, board/lanes.ts:142, plan/revision/transfer.ts:35–39 and plan/read-plans.ts:85–88. |
| Preserve old-file notices through session entry, use fresh liveness checks and count actual factory calls. Keep the version check before usage. | Startup and architecture, commands/crew/open-crews.ts:63–68 and worker-hosts.ts:35–41. tests/open-crews.test.ts:57 already covers wait through migration. |
| Check directed argument classification at the option boundary. Keep active session and pre-start ownership checks. | Startup, runtime/write-guard.ts:34 and commands/plan.ts:44–48. |

## Not adopted, and why

- The old assertion that apply drains saves conflicts with main's tests/revision-review.test.ts:37–58. Keep its stronger conflict and no-drain case. The landed crew/publication.ts already classifies pending evidence and displaced work.
- Preserve the separate pre-start check at commands/crew/direct-crew.ts:33. It guards a different checkout and writer scope. commands/crew/crew-commands.ts:75 checks the active root without launching anything.
- Keep shared hub initialization and damage recovery in hub/open.ts:21–48. Changing storage compatibility for every user is outside this recovery. Inspection must leave worker assignments, queued saves and legacy files untouched.
- Keep the existing provider implementation for observation. crew/cloud-observer.ts:29–72 needs the same identity and push evidence for live recovery. The read path supplies no store mutation and calls only the listing interface. No redesign of board-wide commands or wait synchronization.
