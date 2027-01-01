# Phase 1: persona council on the plan (2026-12-31)

Scope: one pure rule about a branch's PR, its four readers and the Git question they pass in. No new boundary, so three seats. Council: Robert C. Martin (layers and coherence of the whole use case), Linus Torvalds (Git semantics, failure modes, smells), Kent Beck (tests, clean code, maintainability).
Inputs: the recon and preflight notes beside this file, technical §1 and §2. Opinions only.

## Verdicts

| Question | Martin | Torvalds | Beck |
|---|---|---|---|
| Design | Fits, four corrections | Core right, plan too big, two fail-open holes | Fits, four corrections |
| "unknown" | Boolean | Boolean | Boolean |
| The commit | Required argument | Required, tip bound by the caller | Required argument |
| Move of `contains` | Use `plan/git-ancestry.ts` | One helper in `core/local-commits.ts` | Move both functions to `core/` |

## Adopted

| What changes in the plan and where | Why |
|---|---|
| `pullOf` asks a yes/no question. Everything but a proven "yes" keeps the merged PR (amendments 1 and 3) | All three. No PR makes `whyCommitsStay` answer undefined, and that means "send" (`branch-rules.ts:23`). Technical §1 said "nobody says merged and nothing moves", which contradict each other. §1 is corrected |
| An unknown default branch matches every base | Martin, Torvalds. `storedMain` can be empty (`sync/tips.ts:11`), and a strict comparison would then send |
| Only the newest merged PR into main is asked about, once | Torvalds, Beck. Older rows without a merge commit would warn forever. Technical §1 says it so already |
| Forks and merges into another base go out first. An open PR counts whatever its base | Martin. No special case is left |
| The merge has to be here before Git is asked (`hasCommit`, which doesn't fetch) | Torvalds. In a partial clone a bare `merge-base` fetched the missing merge |
| `closed(commit: string)` without a default, and `Leaving.head` required. `whyCommitsWait` takes the bound question as a required argument | All three. A reader that forgets the commit no longer compiles |
| A case in `send-work.test.ts` whose folder contains the merge only from `look.head` | All three. HEAD and `look.head` are equal in the real Git test |
| The claim test starts with a stored merge commit that is missing, then merges it | Beck |

## Not adopted, and why

- **Leave `contains` in `crew/`** (Martin, Torvalds): the phase file and technical §1 move it, because `core/` and `trees/` need it in phase 2. A new copy would be one more of about twenty. The move only changes import lines.
- **Use `plan/git-ancestry.ts`** (Martin): it lacks `--no-replace-objects` and would fetch in a partial clone. `core/` can't lean on `plan/`.
- **Drop the closed PR from the rule** (Torvalds): phase 3 reads it in the same PR, and it is one line of the agreed rule.
- **Rename `pullOf`** (Beck): phases 2 and 3 and technical §1 name it. Its comment says the rule.
- **Put `answer` into the INSERT of the claim test instead of a `gh` answer** (Beck): the phase asks for `roundFor` with an answer, and that also covers how GitHub's fields reach the rule.
