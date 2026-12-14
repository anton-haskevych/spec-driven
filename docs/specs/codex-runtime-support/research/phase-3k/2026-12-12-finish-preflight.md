# Phase 3k · owner preflight · controller to close

## Findings that change the plan

1. launch/interactive-hold.ts:90–154 cannot exercise project mode. Extract shared PR inspection and use planInteractivePr to derive the effective target. Read settings from immutable base, following runtime/codex/held-status.ts:30–39. Use parseSettings problems and exact Git file changes for deploy.paths. Compare listed and detailed rollups with the same exclusions. Preserve explicit holds and current approved review precedence from ../babysit.md:9–13.
2. runtime/codex/interactive-controller-run.ts:40–89 and launch/interactive-request.ts:228–242 demand installed services. Allow only explicit injected private PR ports at the controller, keeping unbound parsing and capabilities unchanged. Share preview, approval and delivery. Use recordedPort, actual receiveInteractiveLaunch and reconcileInteractiveReceiver. Acknowledgement alone cannot advance. No test-injected approval result, selection, receiver verdict or plan.
3. launch/continuation-entry.ts:102–108 and runtime/codex/interactive-receiver.ts:147–163 need a reserved PR refresh after thread/read. Revalidate the same pin, claim, sessions excluding only the verified new idle root, lease, approval and checkout. Preserve unknown delivery. Split helpers before exceeding the house caps.
4. 7be7d882 launch/interactive-pr.ts:181–240 accepts arbitrary policy. Move the simulation to interactive-merge.ts and call only with observed target, verified base and actual policy. Keep authority and close evidence separate, pending after uncertainty, no retry. No live default. Keep 3g blocked.

House Result and typed factories take precedence over exception-oriented canon. Reuse prior preflight for unchanged rules. Tables cover the new wiring.

## Clean Code

| Rule | Verdict and effect |
|---|---|
| Names | Bites. Separate PR launch from InteractiveMergeApproval. |
| Functions | Bites. Split inspect at interactive-hold.ts:90. |
| Comments | Inert |
| Objects and data | Bites. Carry plain target from interactive.ts:99. |
| Errors | Bites. Keep pending at interactive-hold.ts:73. |
| Boundaries | Bites. HeldPrReader decodes rollup at held-pr-reader.ts:177. |
| Tests | Bites. Require recorded turn and independent receipt at interactive-receiver-cases.ts:60. |
| Classes | Inert |
| Simple design | Bites. Keep one planInteractivePr. |

## Clean Architecture

| Rule | Verdict and effect |
|---|---|
| Dependency direction | Bites. Controller composes policy, never the reverse. |
| Circles | Bites. Controller adapter, launch use case, interactive-pr policy, external recording ports. |
| Plain crossings | Bites. Pass InteractiveTarget. |
| Humble object | Bites. Keep RPC in interactive-receiver.ts. |
| Policy and detail | Bites. Read base settings outside planner. |
| REP CCP CRP | Bites. Move close checks to interactive-merge.ts. |
| ADP SDP SAP | Bites. Type-only dependencies for ports at interactive-hold.ts. |
| Screaming architecture | Inert |
| Tests outermost | Bites. Production imports no continuation-fixture. |

## SOLID

| Rule | Verdict and effect |
|---|---|
| SRP | Bites. Reviewer authorizes merge, deploy owner confirms gate via InteractiveMergePort. |
| OCP | Bites. New hosts share planInteractivePr. |
| LSP | Bites. Recorded transport keeps unknown replies pending. |
| ISP | Bites. Expose PR-specific ports without general host switches. |
| DIP | Bites. No ghWrites or live defaults in interactive-merge.ts. |

## DDD

| Rule | Verdict and effect |
|---|---|
| Language | Bites. Use hold-for-review per babysit.md:9. |
| Entity vs value | Bites. Target includes checkout and full head, interactive.ts:99. |
| Invariants | Bites. Plan checks PR, receiver verifies turn. |
| Aggregate | Bites. PendingInteractiveLaunch binds one receiver. |
| Cross-aggregate | Bites. Reconcile independent close evidence after merge. |
| Repository | Inert |
| Factories | Bites. Reuse heldResponse. |
| Service vs policy | Bites. Reuse summarizeChecks. |
| Events | Inert |
| Context | Bites. Keep managed crew disconnected. |
| Translation | Bites. held-pr-reader.ts:158 owns wire validation. |
| Published language | Inert |
| Specification | Bites. Reuse completedGroup. |
| Pure assertions | Bites. Separate reviewedGreen from effects. |

## Amendments and defaults

Test installed refusal and private question, reply, receive, reconcile, stale and busy refusals, changed approval, configured exclusion, hold, review, lost reply and deployment. Use Bun 1.4.4 built-in Glob like pr/checks/verdict.ts:32. Require explicit current merge authority and exact approved review even for auto in this private run. No decision forks.
