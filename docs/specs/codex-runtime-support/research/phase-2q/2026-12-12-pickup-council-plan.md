# Phase 2q · code council on the plan

Scope covers both private pickup routes, verified turn evidence and edit feedback. Three independent read-only Codex reviewers used the adjacent recon and preflight notes and checked the source at 8819ea94.

## Verdicts

| Reviewer | Judgment and reason |
|---|---|
| Architecture · proper layers and clean architecture | Amend. Verify the original suggestion separately from the selected target, including peer proof and readback at managed-invocation.ts:120. |
| Recovery · reliability and maintainability | Amend. Guard the selected attempt across interruption. A per-phase marker alone leaves the old suggestion usable at managed-entry-intent.ts:88–107. |
| Contracts · clean code and test smells | Amend. Check whole replies before phase normalization. context/request.ts:41–45 strips question marks. The current fixture observes only the original claim. |

## Adopted

| Change | Reason |
|---|---|
| Pin the original proposal privately, validate it before resolving alternatives, then bind the selected target and observed reply before claiming. | Preserve drift, interruption and replay checks even when visible text is identical. |
| Use selected target for the entry, readback and hook. Recheck participation, placement and questions. | Hooks run outside implicit selection scope. |
| Register the alternate alongside implicit resume, check actual pack and lease, competing claim, replay and direct turn count. Reject questions, ambiguous choices, discussion and expanded effects. | Observe the requested effect through the caller. |

No rejected amendments or product forks. The original sync decision and controller permissions remain independent.
