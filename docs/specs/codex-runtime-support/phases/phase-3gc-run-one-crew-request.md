---
needs: [3l, 3j]
pr: T
---

# Phase 3gc — Run a crew from one request

**Goal:** Carry one authorized run through worker completion, recovery and replacement.

**Outcome:** The overseer fills eligible lanes and closes two successive workers with one refill and no routine user replies.

**Files to touch:**

- `oversee-crew.md`, `tools/crew/managed-*.ts`, `tools/runtime/codex/{crew-entry-control,crew-confirmation,joined-controller,joined-crew,joined-follow,joined-selection,joined-close,worker-publication}.ts`, worker update, handoff and release callers, and `tools/tests/crew-tick.git.test.ts`.

## Implementation guidance

Compare §§2–3 of both baselines and §7 at `6e621674`. Start at `runCodexCommand` with the private joined binding. Follow [run authority](../technical.md#request-and-run-authority) through initial enrollment, wait, check, tick and recovery. Reuse shared selection and lifecycle policy, V admission and W decisions. Preserve old confirmations as history. A receipt-only trial cannot execute a phase.

Own the worker path required by this cycle now. Exercise actual progress, note, commit, permitted publication or merge-back and verified release. Replace injected completions and manufactured answers in `crew-joined-socket.ts`, `crew-joined-refill-git.ts` and `crew-worker-publication.ts`. Cover the related start, concurrency, board and held cases. Coordinate shared edits with 2r, 2s and 2t without waiting for those broader workflows.

Follow the [worker contract](../design.md#one-session-worker-contract) and [CP1 proof requirements](../workflow-parity.md#confirmation-parity). Start with a registered regression through the highest permitted real caller. Keep [installed group T acceptance](../pr-opening.md#installed-acceptance-by-group) separate.

## Deliverables

- [x] From one request verify first launch, restart, two attributed handoffs, one refill and two closes. Assert separate launch keys, turns, release readbacks and archived handles. No second request, fabricated decision, prewritten task or substituted completion.
- [x] Exercise another eligible lane and scoped board versus named runs. Race controllers, lose an acknowledgement and interrupt between reservation removal and close receipt. Reconcile once without duplicate dispatch, takeover, premature refill or orphaned work.
- [x] Keep status and orientation passive. Honor pause, revocation, human parking, native refusals, uncertain sources and later unowned activity. Continue independent work where permitted. Recover a named held babysitter under its own cap without approving a merge or freeing its slot. Retain unsupported board PR and cleanup holds.

## Private result

[One-request cycle](../research/phase-3gc/2026-12-13-run-results.md) through the private joined command and worker binding. Recorded native boundaries and a disposable file origin. Installed acceptance and public delivery remain open.
