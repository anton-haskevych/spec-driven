# Phase 3o personal preflight, December 12

## Findings that change the plan

1. The numbered route is a different placement contract (launch/continuation-entry.ts:235). Enter through the injected private path at runtime/codex/interactive-controller-run.ts:104 and launch/interactive-request.ts:230 from the actual planning-request.ts:108 caller.
2. pickup-native.ts:55–80 treats the reply as sufficient. A wrong turn can look successful even with correct arguments. Require matching live history on success and after interruption. Preserve a contradictory acknowledgment. Prevent recovery by a new send.
3. review-history.ts:39 and pickup-native.ts:101 expect text alone. Scope the new two-item shape to the routed owner's first turn only. Legacy assignments and decisions retain their original rules. reviewer-receipts-native.ts:63 checks delegates, not the reviewer.
4. tests/real-git-allowlist.test.ts:34 checks import reachability, not scenario execution. tests/real-git/fast-tier.ts:12 excludes Git cases. The first test must reach the original packaged CLI over the recorded sockets. Check the actual request before the panel and replay through findings. No filter edits.

## Clean Code

| Rule | Verdict | Consequence |
|---|---|---|
| Names | Bites | Distinguish receiver, turn, and approval in pickup-state.ts:16. |
| Functions | Bites | Keep route parsing separate from planning-review.ts:51 and launch effects. |
| Comments | Inert | |
| Objects and data | Bites | Keep ProbeRpc inside the adapter as at interactive-port.ts:87. |
| Errors | Bites | Preserve uncertain at pickup-native.ts:50 and the existing unsent null marker. House Result conventions win. |
| Boundaries | Bites | Test native requests at planning-review-cases.ts:26. |
| Tests | Bites | Red on actual skill input at planning-review-cases.ts:92. |
| Classes | Inert | |
| Simple design | Bites | Reuse pickup.ts:110 for reservation. |

## Clean Architecture

| Rule | Verdict | Consequence |
|---|---|---|
| Dependency direction | Bites | Keep routing.ts:84 free of native dependencies. |
| Circles | Bites | Launch selection outside author-review-plan.ts:26, RPC behind interactive-port.ts:87. |
| Data crossing | Bites | Plain private review choice at interactive-request.ts:230. |
| Humble object | Bites | planning-request.ts:108 translates JSON once. |
| Policy and detail | Bites | pickup.ts:145 owns workspace checks. |
| Cohesion REP CCP CRP | Bites | Keep the review input and match together near pickup-native.ts:95. |
| Coupling ADP SDP SAP | Bites | Pass a selected launch operation. Avoid importing planning-request back from the controller. |
| Screaming architecture | Bites | Name the private review route after private-prep.ts:135. |
| Tests outside | Bites | Keep recorders out of the package per planning-review-cases.ts:19. |

## SOLID

| Rule | Verdict | Consequence |
|---|---|---|
| SRP | Bites | Author approves at author-review.ts:80. Receiver verifies at review-entry.ts:118. |
| OCP | Bites | Leave shared delivery to phase 4i. Keep pickup-native.ts:55 resume intact. |
| LSP | Bites | Interactive port must keep the same single-send contract as interactive-port.ts:132. |
| ISP | Bites | No PR terminal or board dependencies for private review at interactive-controller-run.ts:104. |
| DIP | Bites | Inject the operation at pickup.ts:138. |

## DDD

| Rule | Verdict | Consequence |
|---|---|---|
| Language | Bites | Distinguish requested from committed in planning-request.ts:59. |
| Entity and value | Bites | pickup-state.ts:16 owns the changing receipt and fixed plan hash. |
| Invariants | Bites | Reuse reviewerKey at review-evidence.ts:7 before dispatch. |
| Aggregate | Bites | One pickup.ts:120 lock for one clone. |
| Cross-aggregate consistency | Bites | Reconcile external history at pickup.ts:214. |
| Repository | Bites | Reuse advanceLaunch at pickup-state.ts:96. |
| Factories | Inert | |
| Services | Bites | selectInstallation in routing.ts:84. |
| Events | Inert | |
| Context and kernel | Bites | Keep planning approvals in planning-decisions.ts:26. |
| Translation | Bites | Interactive RPC stays in interactive-port.ts:87. |
| Wire language | Bites | Only the first review message carries the selected skill at review-history.ts:39. |
| Specification | Inert | |
| Assertions | Bites | Require complete, exact first history as in pickup-native.ts:104. |

## Amendments

1. Use a private review request with strict stage, target and host parsing. Route the actual planning CLI through the controller. Pin effective Codex, canonical package, native and installer socket identities and local-only inherited permissions to the approved plan. No caller-provided permissions, sessions or approval.
2. Use the existing connected interactive port and bounded terminal for the reserved review. Verify a previously unseen independent named root, current plan and receipt before sending. Recheck the selected first input, actual history and receipt on delivery and recovery. Retain mismatches. Preserve the existing private receiver and legacy text-only paths.
3. Keep the proposed first red. Add a positive acknowledgment path and interrupted delivery cases using the existing registration and isolated runner. No new infrastructure extraction needed. Use the current Bun 1.4.4 transport per technical.md:219.

## Defaults applied

Use the initiating Codex installation for both implicit and explicit Codex. Hold unsupported host switches and uncertain replies. No public activation.

## Forks for you

None.
