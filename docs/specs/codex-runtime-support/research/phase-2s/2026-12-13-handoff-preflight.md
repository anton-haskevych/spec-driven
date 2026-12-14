# Phase 2s · Owner preflight

## Findings that change the plan

1. native-step.ts:65–105 already guards aliases, launch ancestry and unloaded send restrictions. Preserve capture. A test only through phase-dispatch.ts:10–14 misses managed-invocation.ts:126–177.
2. phase-handoff.ts:29–45 excludes fresh file pickups and the current execution owner. shared-handoff-scope.ts:52–82 can prove an already sent joined head. phase-publication.ts:63 and phase-release.ts:31–34 require additional commits. Keep exact publication proof even for an empty tail.
3. phase-approval.ts:39–88 and release-decision.ts:59–125 bind historical approvals. A fabricated answer in a fixture cannot prove the original request. commands/handoff-release.ts:44–127 has a separate recovery port.

## Clean Code

| Rule | Verdict | Consequence |
|---|---|---|
| Names, functions and comments | Bites | Separate binding, note commit and close in phase-handoff.ts:58–106. |
| Data and errors | Bites | Preserve reconcile on ambiguous send in commands/phase-send.ts:67. |
| Boundaries, tests and simple design | Bites | Exercise native and observed callers with Git, replace only external boundaries in tests/managed-request-remote.ts:51. |
| Classes | Inert | |

## Clean Architecture

| Rule | Verdict | Consequence |
|---|---|---|
| Dependency and circles | Bites | Native capture supplies evidence to shared commands/phase-send.ts:44. |
| Plain data, humble object, policy | Bites | Keep native observations outside commands/handoff-release.ts:44. |
| Cohesion, coupling and naming | Bites | Avoid another dispatcher in coordination-request.ts:185. |
| Outer tests | Bites | Assert independent origin state in tests/phase-publication-git.ts:86. |

## SOLID

| Rule | Verdict | Consequence |
|---|---|---|
| SRP | Bites | Keep actor input separate from the project docs policy at native-step.ts:83. |
| OCP | Bites | Leave lane handling in coordination-request.ts:205. |
| LSP | Bites | Both caller forms must prove the same entry at native-execute-entry.ts:29. |
| ISP | Bites | Reuse the narrow ReleaseDecision in commands/handoff-release.ts. |
| DIP | Bites | Preserve the existing runner in phase-binding.ts:47. |

## Domain

| Rule | Verdict | Consequence |
|---|---|---|
| Language, identity and values | Bites | Distinguish note, published and released in commands/phase-send.ts:44 and commands/handoff-release.ts:56. |
| Invariants and aggregate boundaries | Bites | Verify board, branch and mirror independently at commands/release-check.ts:80. |
| Repositories, factories and events | Inert | |
| Services, shared kernel and adapter | Bites | Preserve independent controller verification in runtime/claude/handoff-authority.ts:31. |
| Wire, predicates and assertions | Bites | Compare protected attempt with exact readback in phase-note-receipt.ts:110. |

## Amendments and defaults

Use handoff --note for the complete operation and keep --save-note local. Restrict private transport to file origins. Bind the explicit request or current verified execution to each effect. Commit only the verified file note. Preserve historical evidence and real conflicts. Share send and release checks with 3gc. Exercise the fresh alias and verify main, branch and joined outcomes with no scripted approval. Preserve writer and pilot limits. No product forks.
