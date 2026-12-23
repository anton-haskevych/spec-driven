---
---

# Phase 4 · Hold other work while a release is open

**Goal:** While a release is wanted, nothing new starts on its spec and nothing but its own fixes reaches the integration branch.

**Outcome:** nothing you'd notice yet. It makes the next phase safe. Moderate effort. A push path nobody listed would restart checks during a review.

**Start with [contract 3 and 4](../technical.md):** the `release` field, the two rules, the claim table and the list of pushes. No command can set a release in this phase. Tests put it on a synthetic record. `bun run verify` rejects a writer nobody calls, so that comes with 4a.

**Files to touch** (relative to `skills/spec/tools/` unless otherwise specified)

- `plan/{push-gate,push-hold}.ts`, `commands/claim-hold.ts` and `plan/docs/release-doc.ts` (new), `crew/rules/release-hold.ts` and `plan/release-request.ts` (new, the reader), `plan/docs/spec-doc.ts`, `plan/ops/{spec-branch,continue-branch}.ts`
- `commands/{claim,claim-push,push,merge-back}.ts`, `claims/{world,remote-take,remote}.ts`, `claims/rules.ts`
- `publish/{push,push-commit,merge-back,save,save-send}.ts`, `plan/{record-tick,intents}.ts`, `record/outbox.ts`, `pr/actions/open.ts`
- `commands/crew/{launch-session,tick,tick-refill,targeted-launch}.ts`, `crew/{independent,claim-recovery}.ts`, `runtime/codex/ordinary-crew.ts`

## Implementation guidance

Follow [the hub decision](../ledger/decision-fit-the-hub.md) and [where the release lives](../ledger/decision-release-on-the-spec-document.md). In `claims/rules.ts` pass new facts in. It already reads the bound host, which `fast-spec-operations` phase 2 removes, so add no second read.

One reader fetches the release fresh from the remote for both rules. Callers in `commands/` ask and pass the answer down. Search for every push once more before you start: the list in the contract was made on 2.98.0.

A release and a merge are separate writes. Recording the merge ends spec-branch mode, and the hold has to survive that. A queued tick that is replayed later also pushes, so it asks too. While it waits it must not block the entries after it.

## Deliverables

The tasks are on the board: `phase tick ship-completed-phases 4 <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Proof and handoff

One table test covers every cell of the claim table, a second every push in the list. Extend `tests/crew-tick-scope.test.ts` and `publish-merge-back.git.test.ts`.

Race an ordinary claim against the hold from two clones, in both orders, at one disposable origin, through `commands/claim.ts` on both hosts. Include a lost answer on each side, a session that died between its claim push and its read and then tries again, and one older version with a stale board copy. Inspect local claims, reservations, remote refs and launches.

**The case most likely to be missed:** record the merge as an external one, then claim a phase before `crew continue` ran. The claim is refused and the continuation goes through.

Push from the old integration folder after the merge was recorded and before the continuation. The deleted branch must not come back.

Hand phase 4a the rules and the reader.
