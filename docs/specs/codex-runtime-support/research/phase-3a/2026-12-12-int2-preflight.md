## Findings that change the plan

1. The phase names three routing files. The two callers at launch/interactive-request.ts:155–164 and interactive-hold.ts:238–247 need a common delivery classification. A no-ID failed send remains uncertain. The recon's idle assertion alone misses both callers.
2. A blanket idle exception in continuation-entry.ts:89 would also admit occupied trees before opening. Extend only the delivery refresh invoked by launch/managed.ts:127, using the source-qualified root already supplied at runtime/codex/interactive-receiver.ts:150–151. Keep the full snapshot for physical checks.
3. Generic writer discovery after reservation refuses the attempt itself at runtime/codex/writer-project-local.ts:36–40. Preserve full eligibility before reservation. For this held execute only, refresh the bound approval and active capture, retaining identity, writer floor, both candidates, lease and endpoint. No general willingness to ignore failed checks.
4. tests/real-git-allowlist.test.ts:33–48 and real-git/tripwire.ts:5–11 do not prove delivery or host isolation. Use the existing receiver case registration and a local-only harness. Keep guard lists unchanged. launch/interactive-hold.ts is already at 248 lines and heldRequest is oversized. Extract shared assembly rather than grow it.

## Clean Code

| Rule | Verdict | Consequence |
|---|---|---|
| Names | Bites | refreshDelivery describes managed.ts:127 |
| Functions | Bites | Extract entry refresh from continuation-entry.ts:114 and caller assembly from interactive-request.ts:155 |
| Comments | Bites | Explain reserved approval at interactive-request.ts:158 |
| Data | Bites | Keep SessionRef intact in managed.ts:125 |
| Errors | Bites | House Result values over exceptions per principles.md §15 and routing.ts:217 |
| Boundaries | Bites | Inject port at continuation-entry.ts:35 |
| Tests | Bites | First red exercises control.run in interactive-delivery-cases.ts:58 |
| Classes | Inert | |
| Simple design | Bites | Keep a single delivery classification for both callers |

## Clean Architecture

| Rule | Verdict | Consequence |
|---|---|---|
| Dependency rule | Violated, fix here | Remove continuation-entry.ts:16 import of host assembly |
| Circles | Bites | routing.ts:184 policy, continuation-entry.ts:171 orchestration, numbered-menu.ts:207 edge |
| Plain values | Bites | Use existing LaunchEvidence installation at continuation-entry.ts:48 |
| Humble object | Bites | Keep native RPC at interactive-receiver.ts:147 |
| Policy and detail | Bites | managed.ts:133 owns idle and physical occupation |
| REP CCP CRP | Bites | Both callers use recordedPort from numbered-menu.ts:207 |
| ADP SDP SAP | Bites | Keep interactive-request-host.ts:26 dependency type-only |
| Screaming architecture | Inert | |
| Tests outermost | Bites | Only interactive-delivery-cases.ts:26 knows test setup |

## SOLID

| Rule | Verdict | Consequence |
|---|---|---|
| SRP | Bites | Caller approves, routing.ts:184 owns unsent, managed.ts:124 owns placement |
| OCP | Bites | ContinuationPort accommodates recording and terminal delivery |
| LSP | Bites | Preserve ordinary ManagedTreeDeps refresh at trees/managed-state.ts:99 |
| ISP | Violated, fix here | Remove mandatory RecordedHosts from continuation-entry.ts:40 |
| DIP | Bites | Inject selected port without importing command clients |

## DDD

| Rule | Verdict | Consequence |
|---|---|---|
| Language | Bites | routing.ts:162 separates acknowledged from uncertain |
| Entity and value | Bites | managed.ts:136 sameSession includes source |
| Invariant owner | Bites | Managed checks the root with unchanged snapshot |
| Aggregate | Bites | routing.ts:184 one approved selection |
| Cross aggregate | Bites | Keep lease and ticket ordering at interactive-receiver.ts:155–163 |
| Repository | Inert | |
| Factory | Bites | tests/continuation-fixture.ts:24 keeps typed doubles |
| Services and policy | Bites | No native switch in routing.ts:46 |
| Events | Inert | |
| Context and kernel | Bites | launch/interactive.ts:19 plain request |
| Anti-corruption | Bites | interactive-port.ts:97 validates fresh wire root |
| Published language | Bites | Keep numbered-menu.ts:181 persisted state |
| Specification | Inert | |
| Pure assertions | Bites | Exercise caller result mapping separately from I/O |

## Amendments

1. Bind recordedPort explicitly at callers and typed fixtures. Remove compatibility import and union. Retain direct injection for recorders. Use the existing preview checks. Classify unresolved outcomes without id as pending at both callers. Do not reconcile an unrelated attempt.
2. Give only verifyDeliveryWorkspace a dedicated refreshDelivery(root) on the checked workspace. Keep full ordinary authorization, including host.valid, before reservation. On reserved execute refresh the pinned choice after workspace capture, no rediscovery. Preserve original approval fallback for doubles, exact source and first path, other destinations, writer checks and PR semantics.
3. Red tests for idle and no-ID. Model refusal of discovery during the reservation with doubles. Verify lost turn, busy, competing peer, same-id other source, missing start, stale approval, pending replay, suffix only and known-unsent retry. Keep recorded Git tests on the existing registration. No full or mixed suite.

## Defaults applied

A fresh receiver exception lasts only for the reserved execute refresh. Acknowledgement alone never proves receipt. No new guard or ledger scope.

## Forks for you

None.
