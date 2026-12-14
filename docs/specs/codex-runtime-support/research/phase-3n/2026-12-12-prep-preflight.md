# Findings that change the plan

1. The sender needs a different selection from numbered execution. launch/routing.ts:103–145 requires an open phase in a linked workspace, incompatible with runtime/pilot-workspace.ts:8–29. Route before phase selection through the private interactive controller.
2. The receiving side checks freshness but excludes only a matching sender ID at runtime/codex/planning-spin-off.ts:180. A different fresh thread could consume the dispatch. Bind the observed empty root before sending and recheck its reservation on author writes.
3. The Git tripwire in tests/real-git/tripwire.ts:4–12 excludes the adapter suite. Check the actual registered Git cases separately, including packaged planning, without changing any filter.

## Clean Code

| Rule | Verdict | Consequence |
|---|---|---|
| Names | Bites | Use prep and spin-off as in prep.md:306. |
| Functions | Bites | Separate selection and atomic send in continuation-entry.ts:171. |
| Comments | Bites | Explain the reserved root before sending in interactive-terminal.ts:39. |
| Objects and data | Bites | Keep launch/request.ts:26 data separate from native RPC. |
| Errors | Bites | Keep unknown sends pending per routing.ts:228. |
| Boundaries | Bites | Inject recording dependencies at interactive-port.ts:67. |
| Tests | Bites | Use planning-live-cases.ts:65 to verify actual generated input. |
| Classes | Inert | |
| Simple design | Bites | Reuse planning-spin-off.ts:87, no second seed parser. |

## Clean Architecture

| Rule | Verdict | Consequence |
|---|---|---|
| Dependencies | Bites | Keep host calls outside continuation policy per technical.md:189. |
| Circles | Bites | Controller composes selection, source checks and interactive-terminal.ts:22. |
| Plain values | Bites | Carry paths and digest from planning-spin-off.ts:142. |
| Humble object | Bites | Keep native messages in interactive-port.ts:110. |
| Policy and detail | Bites | Reuse core/people.ts:25 for both owners. |
| Cohesion REP CCP CRP | Bites | Keep prep receipt with the author binding near pickup-state.ts:30. |
| Coupling ADP SDP SAP | Bites | Avoid importing planning-entry.ts from the controller policy. |
| Discoverability | Bites | Follow private-pr.ts:26 naming for private entry. |
| Tests outside | Bites | Use the existing planning-prep-cases.ts register. |

## SOLID

| Rule | Verdict | Consequence |
|---|---|---|
| SRP | Bites | Parent requests. Author decides research and creation in planning-entry.ts:171. |
| OCP | Bites | Keep future review independent of prep dispatch in continuation-entry.ts:62. |
| LSP | Bites | Do not fabricate a phase for interactive.ts:44. |
| ISP | Bites | Narrow terminal plan target to fields read at interactive-terminal.ts:23. |
| DIP | Bites | Use injected native connection in interactive-port.ts:68. |

## Domain

| Rule | Verdict | Consequence |
|---|---|---|
| Language | Bites | Exact prep request in planning-entry-native.ts:48. |
| Entity and value | Bites | One unique attempt and immutable selection per atomic-file.ts:10. |
| Invariants | Bites | Require sender match at dispatch, preserve manual prep at planning-spin-off.ts:163. |
| Aggregate | Bites | Reserve once per child and destination before interactive-port.ts:99. |
| Across aggregates | Bites | Reconcile lost sends from the pinned root, never infer success from checkout state. |
| Repository | Inert | |
| Factories | Bites | Use launch/title.ts:15 for the session name. |
| Services and policies | Bites | Check ownerOf and isOffered from core/people.ts:25. |
| Events | Inert | |
| Context and kernel | Bites | Reuse runtime/planning.ts:35 for file project checks. |
| Translation | Bites | Keep RPC inside runtime/codex per technical.md:189. |
| Published language | Bites | Exact skill and text, planning-entry-native.ts:42. |
| Specification | Inert | |
| Assertions | Bites | Test changed approval and occupied target before interactive-port.ts:99. |

## Amendments

1. Private prep ports through runInteractiveController and launch request dispatch. Reuse the typed bounded Codex operation, shared selection and active coverage. No board or installed fallback.
2. Bind a captured parent request and explicit approval to session, source, owner, checkout, candidate and published seed digest. Use local-only planning checks, publication evidence and existing exclusive file operations. Reserve before start and bind the fresh root before send. Reconcile only that root, no resend.
3. Exercise the packaged planning request with the received input through separate approvals and creation. Test a lost reply, replay and stale changes. Keep tests in new files, register through the small existing case list.

## Defaults applied

The private route accepts inherited or explicitly selected Codex only. Legacy manual prep remains available. A parent can have no waiting edge or no inherited findings under prep.md:313–314. Pin what was approved.

## Forks for you

None.
