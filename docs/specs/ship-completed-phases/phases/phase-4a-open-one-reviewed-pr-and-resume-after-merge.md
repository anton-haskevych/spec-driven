---
---

# Phase 4a · Open one reviewed PR and resume after merge

**Goal:** Let the overseer fulfill one explicit request from clean handoffs through a verified merge and safe continuation.

**Outcome:** Anton can ask for completed work once, leave the team to handle the review, and see the remaining work resume safely. Higher effort. A stray worker could restart checks.

**Start with the [ordinary tick and held review](../research/2026-12-20-wave-3-wait-and-resume.md).** Use the phase 2 evidence, the phase 3a recovery path and the phase 4 hold before enabling early opening. This is the only phase that turns on the requested workflow. See [contract 4](../technical.md).

**Files to touch** (relative to `skills/spec/tools/` unless otherwise specified)

- `skills/spec/{oversee-crew,babysit,execute,handoff,native-entry,SKILL}.md` and README
- `plan/release-request.ts` (the writer), `record/layout.ts`, `plan/docs/release-checks.ts`, `commands/pr/open.ts`
- `commands/crew/{overseer,launch-session,targeted-launch,tick,delivery,transfer-context,continue}.ts`, `crew/{wait-project,wait-board,wait-pr}.ts`, `runtime/codex/ordinary-crew.ts`
- `pr/actions/{open,pr-text,hold,merge}.ts`, `context/babysit-pack.ts`, `board/{flight-targets,flight-pr,attention}.ts` and review routing

## Implementation guidance

Follow [the hub decision](../ledger/decision-fit-the-hub.md). The request lives in `release` on the spec document, not in the run file.

Bind the natural request to the current named controller before the next worker can be placed. Reconcile existing work and freeze the verified release before sending. A pending launch can race the request. Test both orders. Most requests come while workers run, so build that path first: contract 4, *From request to seal*. Keep the hold until the outcome is certain. Restrict only this spec. A concurrent independent spec can continue.

Use the same eligible candidate at launch, pickup, open and retry. Compare the actual PR to the tested branch immediately after creation. Route review to the integration sitter even after its original claim ends. Allow only the release's own fixes. Refresh CI and review evidence for a changed head. The wait compares what `observePrs` returns, so an approval on github.com ends it. Keep it useful through an empty roster and a controller transfer. Never repeat an uncertain GitHub operation.

After a confirmed merge, reconcile and restore the correct destination before refill. Preserve terminal runs, pauses, later approvals and active independent groups. Explain a closed or blocked PR and recover through the same overseer. Independent deployment and publication decisions remain separate.

## Deliverables

The tasks are on the board: `phase tick ship-completed-phases 4a <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Proof and handoff

Extend `tests/crew-edit-wait.test.ts`, `pr-open.git.test.ts` and the [ordinary entry fixture](../research/2026-12-20-craft-delivery.md). Run the full [release B checklist](../pr-opening.md) with no manual branch work, fabricated held result or extra user prompt. Verify the other host's actual shared entry and report any live host behavior left unverified.

A stale sitter checkout ahead of the sealed head must leave the branch and GitHub unchanged on claim, save and open. Change the remote branch between the seal and the create: no PR opens from the old seal, and one opens after the next.

Four ways out need a test each: a sitter's CI fix, a PR closed and given up followed by a second release, a merge at a head that contains the sealed one, and a takeover in a second clone without the run file.

Repeat a blocked request across tick and takeover without enlarging the release. Report whether a PR exists, which work remains eligible and who can resolve the blocker. After merge distinguish recovery in progress from a confirmed start. Verify exactly one successor starts when eligible and none under a pause.

The release owner takes B through the ordinary PR process. Carry installed verification separately after an authorized release. Never make a phase wait for its own installation.
