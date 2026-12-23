---
date: 2026-12-22
spec-phase-at-review: 2 Prove which completed phases are on the branch
agents: [principal-engineer, integration-architect, adversarial-tester, code-quality-reviewer, prior-art-reviewer]
slug: release-hold-and-hub-fit
---

# Review — release-hold-and-hub-fit

*Source of record — do not edit. Actionable findings are applied to the spec and ledger by the review run itself.*

Anton asked for a review of everything, and explicitly of the fit with `fast-spec-operations`. Read at origin/main cb8a402b, live plan v4, hub plan v18. Phase 1 was merged (#140), the crew paused. Four council seats came first (simplicity, failure modes, operator, developer experience), then five specialists on the corrected spec. All five said fix, then proceed. Code paths start at `skills/spec/tools/`. "Verified" means read in the code by the synthesizer. Nothing was reproduced by running it.

## Summary

The approach is right: facts on the board, plain rules, proof before credit, and one PR per request. The alignment edits of the same day set good principles but left the seams open. Most findings sit in one stretch, from the request to the next branch. The spec said well how a spec gets held, and badly how it gets free again. The council found that the hold ended by itself at the merge. After that was fixed, the specialists found that a normal half-built lane would keep it held forever. Both came from existing code that was harmless without a hold.

On the hub: of its three requests one was met (both rules in `crew/rules/`), one was only intended (the hold rule on facts), and one was contradicted by the text (the PR reader). All three are now exact contracts. The hub spec's own text needs corrections, sent to its session (findings 24 to 28).

## Forks put to the user

None. Each finding had a sound answer inside the approved brief. No graduation candidate.

## Resolved by the synthesizer

- **A request made while workers run:** they finish, a phase complete by then joins, nothing new starts, and the PR opens by itself. Letting them build on during the review would contradict Anton's own scope of December 20.
- **The request is the hold,** on the spec document. No separate flag, run id or list of admitted claims.
- **Saved pushes live in `specBranch.pushes`,** one chain for the branch. The council had put them on the phase. The sitter's fixes belong to no phase, and gaps show only in one chain.
- **The layout rises at the seal,** not at the request. Running older workers can still finish.
- **The next branch comes only from `crew continue`.** `crew start` adopts a request and cuts nothing.
- **Phases 3 and 4 split** into 3, 3a, 4 and 4a. Same release, same order.
- **The phase 4 file keeps its old name,** because `publish-docs` doesn't publish a deletion.

## Findings

### The hold

1. **Critical · consensus (simplicity, failure modes) · verified.** The hold was read only for a spec with an integration branch. Recording the merge removes that branch in the same write (`plan/pr-sync.ts:140-149`), so a claim could land before `crew continue`, which then refuses (`commands/crew/continue.ts:58-86`). Now read for every spec on the board.
2. **Critical · consensus (adversarial, integration) · verified.** `commands/crew/continue.ts:166-172` refuses while an unclaimed lane holds commits main lacks. A half-built phase left out of the release is that case, and the hold would keep its worker away. A left-out lane no longer stops the continuation.
3. **High · consensus (simplicity, failure modes, developer experience) · verified.** Request and hold were on the default PR document, which existing code rebuilds, replaces and archives (`plan/pr-sync.ts:52`, `plan/ops/spec-branch.ts:31`, `plan/ops/continue-branch.ts:32`). `delivery` needs a PR number that doesn't exist before opening (`plan/docs/delivery-doc.ts`). Now `release` on the spec document.
4. **High · consensus (failure modes, developer experience, adversarial) · verified.** Claim outcomes were undefined: own claim, take-over, sitter, offline (`commands/claim.ts:107` goes on locally), phases that ship alone. Now one table.
5. **High · consensus (simplicity, developer experience, integration, code quality) · verified.** The push list missed task ticks (`plan/record-tick.ts:55`), queued ticks (`publish/push-commit.ts:11`), saves (`publish/save-send.ts:71`) and `leasePush` in `publish/merge-back.ts:56,76`. Task 4.2 also blocked lanes, which both specs leave free. Now one list, a required check, lanes free.
6. **High · unique (adversarial) · verified by reading the contract.** An invalid seal had no way back, and nobody was allowed to fix a failed gate before the PR existed. The seal can be dropped, and the sitter starts at the seal.
7. **High · unique (adversarial) · verified.** After "carry on without it" the closed PR blocks every later PR from the branch (`pr/actions/open.ts:57-61`, `commands/crew/delivery.ts:61-63`). Closed PRs are archived too. Added by the synthesizer: a later sighting must not bring the archived number back, since its branch still matches.
8. **High · unique (integration) · inferred.** Raising the layout at the request locks out older workers the release waits for (`plan/read-plans.ts:49`).
9. **High · consensus (failure modes, adversarial, principal) · verified.** The crew's run is a local file (`commands/crew/overseer.ts`, `crew/deps.ts`), so nobody on another machine could end a release. The request now belongs to the spec.
10. **High · unique (adversarial) · inferred.** A merge at another head than the sealed one had no outcome.
11. **Medium · consensus (failure modes, simplicity) · verified.** "Older versions are refused" was too strong. A claim reads a local board copy (`claims/world.ts:94`), and `merge-back` never checks the layout, because `readJoinedPlan` returns the plan anyway. Now stated, caught by the sealed head, and tested.
12. **Medium · consensus (adversarial) · verified by reading the contract.** The claims are read again after the seal, the sealed branch is stored, and "was a PR created?" has a defined answer.

### What a release contains

13. **High · consensus (failure modes, developer experience) · verified.** Saving evidence when a worker closes misses sessions a person started (`crew/independent.ts`), and its retry had no source once the row is gone. Now saved with the push.
14. **High · consensus (principal, integration, code quality) · verified.** The sitter's fixes go through `spec.ts push` (`skills/spec/babysit.md:103-114`), so they would read as unexplained and block the first CI fix. They have their own entry.
15. **High · unique (prior art) · verified.** The retry existed already: `sendRecordIntent` and the queue, as for a tick. Used now. Why Git alone doesn't suffice is recorded.
16. **High · unique (operator) · verified by reading the contract.** Unfinished work that exists only in its own lane blocked the whole release.
17. **Medium · consensus (simplicity, developer experience) · verified.** `deliveryOf` silently drops a phase it can't confirm, and `phaseLanded` reads Git, so neither fits as a base. Types and the file that gathers the facts are named.

### Credit and reading GitHub

18. **High · consensus (simplicity; corrected by principal, integration, code quality) · verified.** After a squash and a continuation a shipped phase reads as never merged back (`crew/read-landed-work.ts:98-102`). The council's fix, asking only `phaseMerged`, would have un-landed older merges. It is now an additional reason.
19. **High · unique (synthesizer) · verified.** A merge seen on github.com saves proof only for phases another phase waits for (`plan/merge-proof.ts`, `owedMerges`).
20. **High · consensus (simplicity, failure modes, developer experience) · verified.** The PR reader was described three ways and had no file. The specialists added missing fields (branch, draft, times), the shared row mapping, the single request, and that review ids for waking and for acting differ (`commands/crew/targeted-launch.ts:45-60`).

### Building it

21. **High · consensus (principal, code quality) · verified.** Phase 4 was to deliver a writer nobody calls, which `bun run verify` rejects. It moved to 4a.
22. **Medium · consensus (simplicity, developer experience, code quality) · judgment.** Phases 3 and 4 were too big for one worker each.
23. **Medium · consensus · verified.** Smaller ones: a test file named in phase 2 doesn't exist, the placement map names dropped files, layout raises go through `guardedSpec`, claims are withdrawn with `releaseExactClaim`, the purity check must also scan for the clock and random ids, and the design lacked messages for most waits (operator).

### About fast-spec-operations, for its session

24. **High · consensus (all five specialists and one council seat) · verified.** `technical.md` §3 reads the hold "when the spec has an integration branch". It has none between the merge and the continuation.
25. **High · unique (integration) · verified.** Holds are tied to `feat/<spec>` in `technical.md` §3, §5, §7 and phases 8 and 10. After the first release the branch is `crew/<spec>-<sha>`.
26. **Medium · consensus · verified.** "With a hold, the claim is withdrawn" drops the exceptions. Ask `mayStart`.
27. **Low · consensus · verified.** Phase 4 names `crew/rules/delivery-hold.ts`. It is `release-hold.ts`.
28. **Medium · unique (operator) · inferred.** A commit that waits in `unsent` for a held branch could keep a session from ever being "safe to close".

## Rejected or unverified

- **Keep a list of admitted claims** (failure modes). Not needed: a claim found under a seal is always a late one.
- **Rename the hold to "freeze", or the field** (simplicity, code quality). The hub spec already says release hold. The type is `ReleaseRequest`.
- **Lift the hold in a second write after checking** (developer experience). The atomic write that publishes the branch leaves no gap.
- **Drop saved pushes for Git history** (prior art). It can't assign an unticked commit in a lane with several phases.
- **Raise the layout in the request's write** (council, applied first). Replaced by finding 8.
- Findings 8, 10 and 28 are inferred. The first two are cheap to handle and were applied. The last is for the hub's session to judge.
