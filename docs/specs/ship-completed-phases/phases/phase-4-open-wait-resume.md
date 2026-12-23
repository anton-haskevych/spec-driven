---
---

# Phase 4 · Open one reviewed PR and resume after merge

**Goal:** Let the overseer fulfill one explicit request from clean handoffs through a verified merge and safe continuation.

**Outcome:** Anton can ask for completed work once, leave the team to handle the review, and see the remaining work resume safely. Higher effort. A stray worker could restart checks.

**Start with the [ordinary tick and held review](../research/2026-12-20-wave-3-wait-and-resume.md).** Use the phase 2 evidence and phase 3 recovery path before enabling early opening. This is the only phase that turns on the requested workflow. See [contract 4](../technical.md).

**Files to touch** (relative to `skills/spec/tools/` unless otherwise specified)

- `skills/spec/{oversee-crew,babysit,execute,handoff,native-entry,SKILL}.md` and README
- `commands/crew/{launch-session,tick,tick-refill,targeted-launch,delivery,transfer-context}.ts`, `crew/rules/delivery-hold.ts` (new), `crew/{independent,wait-project,wait-board}.ts`
- `runtime/codex/ordinary-crew.ts`, `claims/rules.ts`, `commands/merge-back.ts`, `publish/merge-back.ts`
- `commands/{claim,claim-push,push}.ts`, `claims/{world,remote-take,remote}.ts`, `plan/intents.ts` and `publish/push.ts`
- `pr/actions/{open,pr-text,hold,merge}.ts`, `context/babysit-pack.ts`, `board/{flight-targets,flight-pr,attention}.ts` and review routing

## Implementation guidance

Follow [the hub decision](../ledger/decision-fit-the-hub.md). The request and the hold live on the board, not in the run file. In `claims/rules.ts` pass new facts in. It already reads the bound host, which `fast-spec-operations` phase 2 removes, so add no second read.

Bind the natural request to the current named controller before the next worker can be placed. Reconcile existing work and freeze the verified release before sending. A pending launch can race the request. Test both orders. Inspect all workers first and keep the shared hold until an unambiguous outcome. Restrict only this spec. A concurrent independent spec can continue.

Use the same eligible candidate at launch, pickup, open and retry. Compare the actual PR to the tested branch immediately after creation. Route review to the integration sitter even after its original claim ends. Allow only the release's own fixes. Refresh CI and review evidence for a changed head. Keep the ordinary wait useful through an empty roster and a controller transfer. Never repeat an uncertain GitHub operation.

After a confirmed merge, reconcile and restore the correct destination before refill. Preserve terminal runs, pauses, later approvals and active independent groups. Explain a closed or blocked PR and recover through the same overseer. Independent deployment and publication decisions remain separate.

## Deliverables

The tasks are on the board: `phase tick ship-completed-phases 4 <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Proof and handoff

Extend `tests/crew-tick-scope.test.ts`, `crew-edit-wait.test.ts`, `pr-open.git.test.ts`, `publish-merge-back.git.test.ts` and the [ordinary entry fixture](../research/2026-12-20-craft-delivery.md). Run the full [release B checklist](../pr-opening.md) with no manual branch work, fabricated held result or extra user prompt. Verify the other host's actual shared entry and report any live host behavior left unverified.

Race ordinary claim take against the hold from two clones in both orders at one disposable origin. Exercise both hosts through `commands/claim.ts` and `claims/remote-take.ts`. Prove the order from the contract: hold then read claims, claim then read the hold. Include retries, a lost answer on each side and one older version that is refused. Inspect local claims, reservations, remote refs and launches. A stale sitter checkout ahead of the sealed tip must leave that tip and GitHub unchanged on claim, direct save and open.

Repeat a blocked request across tick and takeover without enlarging the release. Report whether a PR exists, which work remains eligible and who can resolve the blocker. After merge distinguish recovery in progress from a confirmed start. Verify exactly one successor starts when eligible and none under a pause.

The release owner takes B through the ordinary PR process. Carry installed verification separately after an authorized release. Never make a phase wait for its own installation.
