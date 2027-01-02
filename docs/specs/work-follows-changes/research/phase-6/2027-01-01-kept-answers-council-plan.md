# Phase 6: persona council on the plan (2027-01-01)

Scope: a new hub table of answers from Git that never expire, and board writes that may not ask Git. The risk is a wrong answer that is kept, or work that loses its credit. Council: Robert C. Martin (the whole use case, layers, clean architecture), Kyle Kingsbury (wrong data kept for good, several clones and versions, maintainability), Kent Beck (tests that are green and wrong, smells, clean code), Linus Torvalds (what Git really says, needless parts).
Inputs: the recon and preflight notes beside this file. Opinions only. Martin and Torvalds and Kingsbury each tried a part in the code or in Git.

## Verdicts

| Question | Martin | Kingsbury | Beck | Torvalds |
|---|---|---|---|---|
| Facts, one set per settle, two readers | fits | fits | fits | fits |
| "On main: yes" for good | not a fact | not a fact | — | not a fact |
| The judge asks what the writes will ask | no | — | no | — |
| `skipped` in the ending | drop | — | drop | drop |
| Write again spec by spec | keep | keep | keep | not needed |

## Adopted

| What changes in the plan and where | Why |
|---|---|
| Every answer that read main is kept with main's tip, also "yes". When main moved, one question decides for all of them: is the old tip in the new one? Then "yes" and "adds no code" are carried to the new tip. Replaces two rows of the table in `technical.md` | Martin, Kingsbury, Torvalds: a main that was pushed with force turns "yes" into "no". Today each process asks again, so keeping it would change what counts as merged |
| The paths that a commit adds are kept, not "adds no code". `isSpecDocPath` is applied when they are read | Kingsbury, Torvalds: that is our rule, so it was a conclusion. Two versions could disagree |
| The plan of each write runs once on the confirmed board with `asking`. Then it lands with `kept` | Martin, Beck: `prSyncPlan` asks for documents that the judge skips (`pr-sync.ts:144`, `seen-prs.ts:44`), so a quiet board would end as failed. Replaces amendment 7 |
| A PR that would replace a merged one on its document waits while that spec has an answer that failed or that nobody asked, and while a proof is still owed there | Kingsbury: a task that appeared in between would never get its credit. Beck: "not stale" is an answer that permits the write |
| A "no" and the added paths are kept only when the clone was whole before and after. The check after one answer is the one before the next | Kingsbury, Torvalds: `fetch --unshallow` between answer and check |
| Documents that are invalid are found per spec inside the plan, with `planWrites`, and left out. No second write. Replaces "write again spec by spec" | Torvalds. Same result for 6.6, without a fetch and a push for each spec |
| A lane and the final PR that both change one document make one change (`prSyncPlan`) | Beck: it is a fault in how the changes are put together, and its spec would fail each time |
| `gitMergeEvidence` and the kept evidence move to `plan/merge-evidence.ts`. `recordSeenPrs` is given its evidence | Martin: `merge-proof.ts` is rules and plans, and loads the network |
| `skipped` goes. The ledger entry moves to phase 3, which takes the five minutes away | Martin, Beck, Torvalds |
| `lastsFor` instead of `holdOf` | Beck: "hold" means something else twice |
| `changedPaths` names `--ignore-submodules=none` and `--no-relative` | Torvalds: a person's setting could hide a path that needs a release by hand |
| A hub that can't save loses no answer of this settle | Kingsbury |
| Tests: the kept reader's type is a brand. 6.8 asserts that answers were kept and that a second pass asks nothing, rewrites main, and cuts or completes the clone between answer and check. A store test for "no" after a "yes". Two clones and one PR head. Failed and missing end differently. One small real Git test for what a cut clone says | Beck, Kingsbury, Torvalds |

## Not adopted, and why

- **One tally per settle instead of a reason per spec** (Torvalds): tasks 6.2 and 6.6 ask for the spec, and phase 7 names it to people.
- **Write again spec by spec** (Martin, Beck, Kingsbury): replaced, see above.

## Forks for you

None.
