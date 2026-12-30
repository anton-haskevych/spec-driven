---
date: 2026-12-30
spec-phase-at-review: 1 — A worker that merged main starts (nothing started)
agents: [principal-engineer, integration-architect, adversarial-tester, code-quality-reviewer, prior-art-reviewer]
slug: what-a-commit-claims
---

# Review — what-a-commit-claims

*Source of record — do not edit. Actionable findings are applied to the spec and ledger by the review run itself.*

## Summary

**Verdict: fix, then proceed.** Everybody agrees on the core: work a save out from HEAD and origin, record it in the branch before sending, one push, no stored position. As written the save could take an agent's code back without a word (1) and leave out a document that was put back to an older text (3). Both were reproduced in real Git, fixed in the spec and tried again. The other weight is at the edges: the time between two releases, saves that are stuck already, and the queue.

**Council**, first and on the whole spec: Linus Torvalds, a SpaceX flight-software engineer, Robert C. Martin, a developer-experience professional for agent tools. All four reported. Their verified points were applied before the specialists read the spec.

**Specialists:** all five reported. No role is missing.

## Forks put to the user

None. No finding changed the goal, the scope or an outward contract, and no two reviewers contradicted each other on a decision.

## Resolved by the synthesizer

- **One parent for the document commit**, not the merged bases. Both passed all 18 cases. One parent needs no answer for bases that conflict.
- **What is missing on main** is read from the merge of main and HEAD, not from a comparison with one base or with all. It is one rule for saving and for `close-check`, and it doesn't name documents that only a teammate went on with.
- **A push that carries the branch goes without main's turn**, a push of documents alone takes it. A project hook can run for minutes on the branch's code, and nobody should wait for that. When main moved meanwhile, the second push has only documents.
- **Taking over a queued save** computes the difference again with `documentDelta`. Joining two stored differences by hand was the first correction and is worse.
- **News of a save that needs somebody** uses the kind `saved-edits` that exists. Older sessions hear it too.
- **Leftover notes of older versions**: ignored from phase 3 and 5 on. Shipping 5 and 7 together would also do, but makes one release of four phases.
- **Phases 3 and 5 stay parallel** although both touch `commands/publish-docs.ts` and two guides. The edits are in different functions and paragraphs, and waiting costs more than one merge.
- **Keys** are looked for in the agent's own commits, once for both refs. The document commit holds nothing that isn't in them.

## Findings

All verified in the code unless marked. "Council" names the seats.

### The save

1. **The document commit claims code that it lacks** · critical · consensus (Torvalds, SpaceX) · reproduced. It had the first merge base's files and all merge bases as parents. After an outdated main was merged between two saves, 11 of 18 cases merged code wrongly, 8 without a conflict: an agent's revert undone, in the pull request too. The author's model never changed code on main. → One parent. `research/2026-12-30-probes/code-through-saves.ts.txt`.
2. **A leftover note blocks `resolve-docs` for good** · high · consensus (principal, integration, adversarial, quality). Phase 5 stops clearing `publications`, conflict fixes obey it until phase 7, one release later. Two such rows are in this Mac's hub today. → `resolve-docs`, its clean-up and lanes ignore rows that aren't a fix with a side folder of this session, from phase 3 (main) and 5 (branches) on. A row in the guard's table.
3. **A document put back to its older text never leaves** · high · unique (adversarial) · reproduced, 2 of 4 cases lost. → Missing is what the merge of main and HEAD would change on main. 0 of 4 lost, the 18 code cases still pass. `doc-put-back.ts.txt`.
4. **A document conflict would hold back code** · high · consensus (SpaceX, Martin, DX). Today the branch is pushed first (`publish/save.ts`). → Only main waits.
5. **Nothing says what each command sends** · high · consensus (SpaceX, Martin, DX). `push` on a branch sends no documents today, and `docs: branch` was never mentioned. → A table.
6. **The result type allows nonsense and loses true outcomes** · medium · consensus (all four seats, quality). → One fate per ref, `next` as data, "turned-down" instead of "refused", which means a lost race one file away.
7. **Duties of `openSave` without a new owner** · high · unique (Martin). The main folder's turn, landing a queued save. → A table.
8. **Each retry adds two commits to the branch** · medium · unique (Torvalds). → The same document commit is used again.
9. **The turn for main covers the project's hooks** · medium · consensus (principal, adversarial). → See above.
10. **Moving `overlay` makes an import cycle and refuses executable files** · high · unique (quality). Two files in this repository's specs aren't plain. → A plain helper that keeps modes. The check for ordinary documents stays with the queue.
11. **Lanes need to step in halfway** · medium · unique (quality). → Two functions, prepare and send.
12. **A document that a person cleared is held again** · medium · unique (integration). A clearance names a commit, and the document commit is new. → See above.
13. **Origin's branch tip is needed and never read** · medium · consensus (integration, quality). → Step 1 reads both.
14. **The save becomes async but waits with a blocking call** · low · consensus (Martin, prior art). → `awaitDestination`.

### Judging a push

15. **It can't live where the spec put it, and four callers go around it** · high · consensus (all four seats). `pushOutcome` has no Git. → A function of its own, a pure rule, a list of who uses it.
16. **"No answer" was taken for a no** · high · unique (Torvalds). Claims wait two minutes for such a push. → Stays unknown. "Ours is there" is ancestry, not equality.
17. **A failed hook or a protected branch was taken for a lost race when main moved** · high · consensus (adversarial, quality). It would run a failing hook five times and hide its reason. → A no that names a hook or a rule, or that never left, is a real no.
18. **No answer for callers that don't know what origin had** · medium · consensus (integration, quality). → For a plain push, a tip that our commit builds on is "unchanged".
19. **`listRefs` always asks `origin`, the board pushes to a pinned address** · low · unique (prior art). → It gets the destination.
20. **`held-commits.ts` pushes and stood in no list; helpers of `save-send.ts` have other users** · low · consensus (integration, prior art, quality). → Named.

### The queue

21. **Nobody would set `landed` any more** · high · consensus (Torvalds, SpaceX, Martin). → One change in the hub, repaired on each delivery.
22. **A newer row doesn't cover the older one** · high · consensus (Torvalds, principal, prior art). It is only the difference. → Computed again over both.
23. **Taking over is open to crashes, late pushes and rewritten history** · high · unique (adversarial). → Fresh pins and one switch, all proposals stay pinned, saves from another history no longer refuse each other.
24. **Other readers of `held`** · high · consensus (principal, integration, adversarial, quality). `close/gather.ts`, `localReviewMatches`, `heldConflict`, the overlap in `delivery.ts`. → All go through the standing.
25. **Saves held today stay held** · high · unique (adversarial). → A held row without a stored kind gets one new try.
26. **The failure rule had no module and no stored result** · medium · consensus (Martin, prior art). → `queue-rules.ts` and a column. `doc_conflicts` goes out of use.
27. **A gate that couldn't look counts as a no** · medium · unique (prior art). → Try again.
28. **The news would reach nobody** · medium · consensus (integration, prior art, quality, adversarial). The kinds are listed in SQL in `sessions/dropped-changes.ts`, and a closed session never asks. → Existing kind, and the next session hears it when the owner is gone.
29. **A save with nothing left to send never lands** · low · unique (principal). → It lands at the main it was compared with.

### Conflict fixes, worker start, guard, plan

30. **A bare `git merge --ff-only` can damage the folder** · high · unique (prior art). With autostash it leaves markers and succeeds. → `fastForward`.
31. **Without the round nobody can tell age, owner or "landed"** · medium · consensus (adversarial, prior art). → From the side branch's commits and the folder's own Git files. Folders of older versions are still read.
32. **"The next merge of main brings it" was false in its own case** · medium · unique (DX). → Two lines.
33. **"Run this again" against the guide's "never retry"; two meanings of "saved"** · medium · unique (DX). → The full command. "Not on main yet".
34. **A new worker could lose its branch check** · high · unique (SpaceX). The noted commit also decided whether the folder is looked at. → The condition changes.
35. **The guard could be green while broken** · high · consensus (SpaceX, Martin, DX, quality, prior art). `test.failing` takes any failure, a dead process wasn't played, "true" had no check, the queue's sender is a process of its own, the size was open. → Exact ends, four fates, a check per line, named entries, separate budgets, `holdsInEveryOrder`.
36. **The lint can't tell a push from a fetch** · medium · consensus (Martin, DX). → A way of its own.
37. **Phase 7 needs phase 3** · medium · unique (integration). → A wait with its reason. 8→6 and 8→7 get theirs.
38. **Phase 2 also changes rows of phase 4's table** · low · consensus (SpaceX, integration). → Said there.
39. **The neighbor builds on `publishDocs`, which phase 6 deletes** · medium · consensus (all four seats). → Phase 6 moves whatever uses it by then.

Work kinds: all eight phases are code, with one kind each and no approvals (integration, checked again).

## Rejected or unverified

40. **`same-files-as` between 3 and 5** (integration). True, not needed. See above.
41. **Phase 4 waits for 2** (SpaceX). The rows can be changed when main comes in, and phase 5 waits for 2 already.
42. **`setup-and-check-workers` waits for phase 6 here** (Martin, Torvalds, DX). Another spec's order. Phase 6 takes the helper along instead, whichever is first.
43. **A cleared document whose branch may not move** (integration, second half of 12). It takes a person's clearance and a closed branch at once. Nobody was hit. The line tells the reason, and the document leaves with the branch.
