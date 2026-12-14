---
needs: []
pr: R
---

# Phase 3p — Launch the selected sessions once

**Goal:** Deliver explicit launches and valid Next sessions selections through the real route.

**Outcome:** One selection can start two distinct ready targets once each. A busy or shared tree remains protected.

**Files to touch:**

- `SKILL.md`, `tools/runtime/codex/{interactive-controller-run,active-capture}.ts`, `tools/launch/{interactive-request,interactive-request-approval,continuation-entry,numbered-menu,numbered-choice}.ts` and delivery tests.

## Implementation guidance

Compare SKILL.md at `22e7ec7b` line 171 and `6e621674` line 231. The private multi-row preview and test-only `numberedApproval` cannot prove dispatch. Bind the most recent numbered list, user selection, targets and host. Require neither a previous publication reply nor a new launch phrase.

Follow the [worker contract](../design.md#one-session-worker-contract) and [CP1 proof requirements](../workflow-parity.md#confirmation-parity). Start with a registered regression through the highest permitted real caller. Keep [installed group R acceptance](../pr-opening.md#installed-acceptance-by-group) separate.

## Deliverables

- [x] Deliver an explicit request and natural choices including “start 1 and 2”, a pasted row and default assent to row one. Check actual starts, host inheritance or override, distinct trees and one start with deferral for a shared tree.
- [x] Preserve the meaning of a later PR menu. With no valid menu redisplay and wait. Refuse changed targets and busy trees. Reconcile partial delivery by row without resending successful, refused or uncertain starts.
