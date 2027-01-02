# Phase 3: persona council on the plan (2027-01-01)

Scope: a repeat every five minutes goes, so each thing that stays open has to say so itself. The risk is work that stays undone for a day without a word. Council: Robert C. Martin (the whole use case, layers, clean architecture), Kyle Kingsbury (lost work, several clones and versions, maintainability), Kent Beck (tests that are green and wrong, smells, clean code), Linus Torvalds (needless parts, what Git really says).
Inputs: the recon and preflight notes beside this file. Opinions only. Kingsbury and Torvalds each ran a failing fetch through the code.

## Verdicts

| Question | Martin | Kingsbury | Beck | Torvalds |
|---|---|---|---|---|
| The shape: whole board, a stamp, and a pause from each open cause | fits | fits | fits | fits |
| Older merges go once the hole is closed | yes | yes | yes | yes |
| "Absent: a day" | no | no | — | no |
| `SETTLE_RULES` stays 1 | yes | yes | yes | yes |
| The first test | wrong one | wrong one | wrong one | wrong one |

## Adopted

| What changes in the plan and where | Why |
|---|---|
| `SettleEnding.again` is required and a number of milliseconds, 0 for the next read. Replaces "absent: a day" | Martin, Kingsbury, Torvalds: a forgotten cause would get the longest pause. Phase 4 can put a time in without another type |
| `settle.ts` takes the minimum of all pauses. A failure of the PR half can't push out the next read of a fresh release | Martin: the spread in `endingOf` would overwrite it |
| One predicate says whether GitHub still has the word about a merge. It lives in `release-observe.ts`, which asks by it, and `settle-live.ts` adds only the pause. `isUndecided` goes | Martin, Beck: amendment 4 kept recon hole 3, a settled row without files |
| A fetch that failed is "failed", and "missing" means that origin was asked and the commit still isn't here | Kingsbury, Torvalds, both tried it: one network blip would delay a fresh merge by an hour |
| The mark of a cut clone is kept beside the remembered answer, is a doubt of its own and no "unknown", and is set only when a whole clone could keep the answer | Martin, Beck: a second reader would hear nothing. Kingsbury: a short commit id is never kept and would come back each hour |
| `passedOver` is collected around `publishable` in `settle.ts`. `livePlan` and `publishLive` stay | Martin, Torvalds |
| `release_problem` and the row of the project are both written while the lease is held | Kingsbury: a PR read during a settle would leave an old problem there for a day |
| First test: the real settle behind the real start, with a fetch that fails once. Then a wait for a person in front of a release without an answer, and a claim that came and went | All four: a test with made-up endings checks the timer and never the label |
| `settle-live.test.ts:124` checks that a settle ran. The made-up GitHub gets runs and silence | Beck: with a day's pause its cases would never run and stay green |
| Quiet boards are `{}`. For missing commits the test says that other specs add nothing | Beck: counts per kind would break with a harmless rewrite |
| `technical.md` says: a clone that lacks a commit can keep a whole one waiting for an hour. A forgotten `SETTLE_RULES` shows after a day. A failed release and a refused write still come back every five minutes until phases 4 and 7 | Kingsbury, Torvalds, Martin, Beck |

## Not adopted, and why

- **Three results of `paths()`** (Torvalds): the concern is met. Paths that can't be read are no longer GitHub's turn, and Git's doubts give the pause. "Not on main" has no doubt and waits for main.
- **Drop the test with 1,000 specs** (Beck): task 3.9 asks for it. It uses only finished specs and one settle.
- **Save answers together when main moves** (Torvalds): 0.35 s for 1,000 answers, and the CRM has about 6 that read main. Noted in `technical.md`.

## Forks for you

None.
