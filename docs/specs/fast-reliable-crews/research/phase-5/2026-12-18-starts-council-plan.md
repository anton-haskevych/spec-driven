# Phase 5 council

Parallel execution shares writer admission, machine slots and live controller state. Three independent reviewers assessed the amended plan before implementation.

| Reviewer | Verdict | Adopted |
|---|---|---|
| Concurrency engineer on lock ordering | Amend | managed-run-capacity.ts:22,52 has the same text before entry and after lock loss. Distinguish contention structurally. Wait outside capacity and workspace guards. |
| Domain architect on receipt ownership | Amend | native-crew.ts:202–213 awaits between native mutations. Recheck authority there, preserve the original receipt on takeover, and leave retirement's strict run comparison alone. |
| Test engineer on realistic coverage | Amend | crew-reservation-race.test.ts:97 exercises managedTick. Use ordinary crewTick through dispatchLegacy without fake.launch. Launch from an independent async context to avoid inheriting the paused writer. |

## Decisions

Keep one owner for each reservation and compare exact rows. Separate controller actions from late evidence. Extend the existing stopped and sixth-slot cases with changed membership. Reject relying solely on a scan count or synthetic placement to show safety. No user fork.
