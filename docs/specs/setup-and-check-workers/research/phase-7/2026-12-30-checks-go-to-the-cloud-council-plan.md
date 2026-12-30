# Phase 7: persona council on the plan (2026-12-30)

Scope: a policy table, a text for an agent that has nothing else, and recovery of changes nobody can undo. Council: principal engineer (whole use case, layers, maintainability), flight-software engineer (failure and recovery), author of agent instructions (text, tests, smells). Inputs: the recon and preflight notes beside this file. Opinions only, nothing was run. Paths are under `skills/spec/tools/`.

## Verdicts

All three: the shape is right, the policy in `who-runs.ts`, the history in `cloud-places.ts`, one choice of text in `cloudBrief`. All three: an outside change can still be made twice.

## Adopted

| What changes in the plan | Why, checked in the code |
|---|---|
| For work without code the hand-off note keeps every text of the worker that is no evidence, not only the newest (`rules/cloud-report.ts`) | All three. A "still here" after "creating account X" would be all the next one reads |
| The short text says so too: repeat a change that isn't settled, and read the commits of the phase's branch when looking first | Same. An inherited note is replaced by the new one |
| A stopped cloud worker counts as somebody before (`wasBegunBefore`) | Two. `end` marks it `stoodDown` after it worked. Only here does that mean "before its claim". A declined launch still counts as nobody |
| Before each note the worker looks whether its branch on origin is still where it pushed it. If not, it changes nothing and ends | All three. A closed worker isn't stopped, its branch is swept, and a plain push makes it again |
| **Plan item 2 is dropped.** Setup is always asked as "by itself" in the cloud | Silent, stopped and brought back ones are held or stay here. What is left is a finished setup that got a new task, and that would go to the cloud with nobody naming it. `design.md` says "only when named" |
| The first line, "A commit finishes one", the merge checks and the last example get a version for each kind | Two. "A commit finishes one" leads to the refused `Spec-Task` |
| "A task that can't be done here: ask" and the rule for a changed plan reach both kinds, the gate rule says "or change" | One. A check would lose it with *Build* |
| Reach is told as seen on a Claude machine, to be tried elsewhere | One. Phase 5 looked at one |
| The Git test of the examples passes the kind. Each kind is also tested for what it must not be told | One. `readReport` without `work` judges as code |
| A shared branch counts as gone only when origin says so | One. A network failure still refuses |
| `technical.md`: "going on counts as named" is for this computer. The comparison of the code text is done once | All three |

## Not adopted

- **`claimedAt` as the sign that a stopped worker began** (principal): a cloud row has it from the launch, so it says no more than `cloud` does.
- **"What your rules ask before a push" instead of "run your checks"** in `cameBackText` (text): a worker without code has no checks for a commit in its text, and the sentence goes to code workers too.

## Known and left

A worker that was closed between its look at the branch and its change still makes it, and so does one whose branch is kept because its last commits didn't fit. Nothing on this side can stop a cloud machine.
