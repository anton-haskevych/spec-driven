# Phase 3 persona council on the plan (2026-12-27)

Scope covers competing main writers, uncertain Git replies and closing a session.
The architecture reviewer traced ownership and maintainability across all callers.
The concurrency reviewer checked recovery, Git boundaries and lease order.
The test reviewer checked test design, misleading results and code smells.
Inputs include the phase, recon and preflight beside this note, and shared tool sources. Opinions only.

## Verdicts

| Question | Architecture | Concurrency | Tests |
|---|---|---|---|
| Destination turn | Keep separate from folder and evidence | Release after sender | Test while pending |
| Missing replies | Keep original owner | Check exact SHA | Preserve uncertainty at caller |
| Finish | Structured results | Preserve evidence | Also prove recovery |

## Adopted

| Change | Reason |
|---|---|
| Test named overlap first with separate live processes and a paused hook, including a field writer from another clone and unrelated progress. Assert original pending identity, fresh parents and one hooked push each. | All reviewers. publish/publications.ts:36 distinguishes senders by process. |
| Keep one destination helper outside the hub. Take before begin on main and leave the sender before returning ownership. Release feature and lane turns before catch-up. | Architecture and concurrency. publish/save-attempt.ts:51-79 and publish/merge-back.ts:65-69. |
| Preserve prior identity across repeated missing answers. Pin the lane input before waiting, check scope and holds, and signal outstanding merge work. | Architecture and concurrency. publish/named-save.ts:32-51 and crew/deliver-lane.ts:51. |
| Classify the target ref first, confirm the attempted SHA on ambiguity and remove the unconditional failure claim in commands/join-tidy.ts:49. | Concurrency and tests. core/land-on-main.ts:28-31. |
| Keep recovery explicit through finish. Test a single refusal with no release and a successful recovery with newer work. | Architecture and tests. commands/publish-docs.ts:21-31 and close/finish.ts:34-47. |

## Not adopted, and why

- Running a real Git suite for overlap (tests). The phase names unit files and the project gates restrict real Git runs. Use separate Bun processes, real hub state and a controlled Git runner at the push boundary. Count hook-enabled pushes and check conditional parentage. The existing real Git cases in tests/save-recovery.ts:31 exercise actual hooks.
