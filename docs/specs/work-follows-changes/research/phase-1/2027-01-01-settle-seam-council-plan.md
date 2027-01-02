# Phase 1: persona council on the plan (2027-01-01)

Scope: a new boundary around a background job, and the fixture all later counts rest on. The risk is a count that is green and wrong. Council: Robert C. Martin (the whole use case across components, layers), Kent Beck (a fixture that can't lie, clean code), Linus Torvalds (what Git really answers and costs, smells, maintainability), a performance-regression engineer (builds phases 2 to 8 on it).
Inputs: the recon and preflight notes beside this file. Opinions only. The claims adopted below were checked in the code.

## Verdicts

| Question | Martin | Beck | Torvalds | Regression engineer |
|---|---|---|---|---|
| Whole design | fits | fits | fits, move one step | fits |
| A settle that writes nothing has an honest Git count | no | no | no | no |
| `settlePublished` | stays in `live-policy.ts` | stays, perhaps another name | into `settle.ts` | stays |
| First test | needs the hub to follow | needs a PR the board calls open | needs a stacked commit | needs a merge main lacks |

## Adopted

| What changes in the plan and where | Why |
|---|---|
| The fixture counts calls of the record port by method, beside the Git questions (amendments 3, 4). Preflight finding 3 is wrong | All four. A finished phase whose merge can't be proven stays in `olderMerges` (`sync/older-merges.ts:14`). Once GitHub confirms it, every settle calls `writeRecord` (`sync/settle-live.ts:67`), which fetches and reads the board before it says "unchanged" (`record/write.ts:47-60`). The fake record hides that |
| The fixture's record has `landed`, which puts a write into the hub at once through `storeWrite` | Beck. So does the real port (`record/ref.ts:39`). One settle proves and releases, because the release half reads the board again (`sync/live-policy.ts:36`) |
| That second read of the board stays, also in `settle.ts` | Martin, Torvalds |
| `settlePublished` moves into `settle.ts` as a step that nobody else can call, with the interface of the ports there. `live-policy.ts` keeps its two questions to Git. Amendment 6 goes | Torvalds. The type in `live-policy.ts` would only dodge a loop that the split makes. Both halves get one set of answers in phase 3, and the place for that is the settle |
| The ports are called `BoardSettlePorts` | Martin. `SettlePorts` is taken (`sync/settle-attempts.ts:10`) |
| Kinds of work the caller chooses: merged while the board still calls its PR open, merge not on main yet, commit beside the PR, commit that is missing, commit on top of the PR with code of its own, waiting for a manual release with several phases on one merge, done | Beck (open PR: no test runs the sighting path), Torvalds (the stacked commit is the only one that costs a `git log`, `plan/merge-proof.ts:145`), engineer (reads of main, phases that share a merge, "missing" can never reach 0) |
| `mainMoves()` moves `docs_tip` along | Engineer. Otherwise `documentsAt` asks on its own |
| Settle until the board stands still and GitHub was asked nothing, with an upper limit | Torvalds, engineer. Ten merges a settle (`sync/release-observe.ts:44`), and one that is held writes nothing |
| The quiet settle's answer is checked too | Beck. "source checkout" or "another observer" would also give low numbers |
| Questions nobody answered are collected and fail the test after the settle | All. `observe` catches everything (`sync/release-observe.ts:112`) |
| Expected numbers are a cost for each kind times how many there are, plus a constant | Beck, Torvalds |
| 40-hex ids, and a missing commit is 128 also when it is compared with itself | Torvalds |
| `fakeRecord` indexes only new commits | Torvalds. It hashed the whole history for each document |
| A small case for the three answers of `fake-history.ts` | Beck. Through the settle, "sibling" and "missing" both end as "no proof" |

## Not adopted, and why

- **No case of its own for the history** (Torvalds): the counts would differ, but a wrong answer would show as a wrong number with no hint where. It is three lines.
- **Seed the large board already settled** (engineer): that needs made-up `release_checks`. Settling until it is quiet uses the real ones. Only if it takes too long.
- **Another name for `settlePublished` in `live-policy.ts`** (Beck): settled by the move.
- **`specBranch.cutFrom` and recoveries of failed releases** stay out of the fixture, which says so. Phases 5 and 4 need them.
- **Building the record port in `settle-ports.ts`** (Martin names it as an exception): `gitPorts` needs the same one for its history, so it goes on making it.
