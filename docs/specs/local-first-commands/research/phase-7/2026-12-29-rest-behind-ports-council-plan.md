# Phase 7: persona council on the plan (2026-12-29)

Scope: a boundary between local and remote Git, reads that move to a copy that can be old, and tests that leave real Git. Council: Alistair Cockburn (the port, coherence of the whole, clean architecture, layers), Martin Kleppmann (stale reads, races, maintainability), Linus Torvalds (needless parts, what Git does, smells, clean code), Michael Feathers (tests and blind guards).
Inputs: the recon and preflight notes beside this file. Opinions only.

## Verdicts

| Question | Cockburn | Kleppmann | Torvalds | Feathers |
|---|---|---|---|---|
| `Git` is local by type, `remoteGit(git)` goes out | fits, lint enforces it | keep | fits, as a function and no method | fits, the compiler is the test |
| `join`, `record export`, `join --tidy` from the hub | `join` only with the banner on main | the same, "yes" only | keep `needs` with the read | `waitFirst` has to see the new words |
| `shared-lane` from the hub | three answers, not two | branches and claims of one moment | drop the second look at claims | test an unpublished lane |
| `continuation-plan`, `save.ts` stay live | yes | yes | yes | yes |

## Adopted

| What changes in the plan and where | Why |
|---|---|
| The raw way out is a function in `core/remote-git.ts`, no member of `Git` | Torvalds: a method shows in no import, and every fake would need it. TypeScript accepts a `Git` where any words are allowed, so it needs no cast |
| Each of Git's own options is typed with what follows. `remote` allows `get-url`, `-v` and nothing else | Torvalds, Cockburn, Feathers: `--no-replace-objects fetch` and `remote show origin` would compile |
| The lint rule reports `["git", ...words]` outside `core/`, and `trees/acquire.ts` and `trees/place-system.ts` fetch through `publish/` | Feathers: both run `ls-remote` and `fetch` past the type and the rule. Checked |
| The rule also counts the helpers that go out by name: `pinDefault`, `pinBranch`, `bringCommit`, `leasePush` | A file can have no word of its own and still wait. Follows from the finding above |
| A branch that origin was listed without is absent. "Never listed" is unknown. `kept-work` says nothing about an absent one, `shared-lane` starts an unpublished lane | All four. Checked in `listed-branches.ts:17-18` |
| A crew's look asks for the branches with the board and the claims (`branches` in `Need`). `shared-lane` holds when the branches were listed before the claims | Kleppmann: claims are 15 s old, tips 60 s. A lane that somebody took, fixed and gave back in between would look free at its old commit |
| `shared-lane` doesn't ask for claims again | Torvalds, Cockburn: `world.claims` is checked at `:61` |
| `join` answers from the hub only when the plan is there and main has the banner. Else it asks origin as today | Cockburn, Kleppmann: a banner that failed would never land, and a hub that is behind would refuse |
| `knownDefaultBranch` (hub, then origin/HEAD) and `defaultBranch` (then `gh`). `storeTips` also notices a new name at the same commit | Torvalds: origin/HEAD is stale after a rename. Checked in `sync/tips.ts:33` |
| `core/land-spec-field.ts` gets the branch from its caller | Cockburn: `core/` may not read the hub |
| `export`, `--unjoin` and `--tidy` join the words of the `waitFirst` test. `real-git-allowlist` runs in every `verify`. Each exception has one of the approved kinds | Feathers: a new `fresh`, a wrong cap and any reason would pass |
| Tests: delete `ship-command.git`, `owner-command.git` (two cases go to `landing-decisions`), `pr-log.git` and `session-stamp-command.git` (one case each moves). Move `claims-live` to fakes | Feathers, case by case |
| Comment on the type: local says which words, not that nothing is fetched | Torvalds: a partial clone can fetch by itself |

## Not adopted, and why

- **A wrapper around `Runner`** — nobody asked for one. The gap (words in a variable given to a raw runner) is named in the ledger.
- **"origin's listing is older" as its own message in `shared-lane`** (Cockburn) — replaced: the look asks for the branches, so it isn't older.

## Forks for you

None.
