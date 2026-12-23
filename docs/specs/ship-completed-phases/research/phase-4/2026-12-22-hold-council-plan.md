# Phase 4: persona council on the plan (2026-12-22)

Scope: a shared hold across claims, launches, pushes and a replay queue, with races and old versions. Council: Martin Kleppmann (ordering, crashes, stale copies), Robert C. Martin (layers, coherence of the whole path), a site reliability engineer (what a refused session reads, who cleans up, smells), Kent Beck (tests, clean code, maintainability). Inputs: the recon and preflight notes beside this file. Opinions only.

## Verdicts

| Question | Kleppmann | Martin | SRE | Beck |
|---|---|---|---|---|
| Whole design | Keep, fix three first | Sound, four boundary changes | Ship after five changes | Fits after one correction |
| First test | A sequence, not the table | `claimCommand` | `claimCommand` | `claimCommand` |

## Adopted

| What changes | Why |
|---|---|
| First test: `claimCommand` with a release written just before the claim's push. No ref, local claim, reservation or receipt may stay | All four. The pure table passes when `claim.ts` never asks |
| A claim whose push wasn't confirmed counts as unread | Beck. The other side can't see it (`claim.ts:107`) |
| Unread takes back only a new claim. A take-over or own claim is refused and stays | SRE. The displaced claim would be gone while its session may work |
| A waiting tick is stored as `refused` plus `waits`, and is tried again | SRE. Older versions skip refused entries, so none of them pushes it. Overlays leave it out too, which clears Kleppmann's first point |
| Before a tick waits or is refused, look whether its commit is already on the branch or on the one that followed | Beck, Kleppmann. Covers a lost reply, and the join commit holds the shipped head |
| `pushLane` answers `held`, after the lane was saved under its own name | SRE. `moved` prints "run it again", which would loop |
| `save-send` asks before it records a pending push | SRE. Otherwise "Do not resend" stays with nothing to clear it |
| "This branch was replaced" is its own function over the plan, asked also without a release. The current branch wins when a name is used again | Martin, Beck |
| One function says who the sitter is, for the gate and for the saved push. It needs the claim and the current shared branch, so nobody is the sitter once the merge is recorded | Martin, SRE |
| Only `continuePlan` may end a release. `specBranchPlan` refuses otherwise | Martin. It serves `crew start` too |
| `launch` asks, not `startIndependent` | Martin. That function owns reservations |
| Tests: tables for the rules, fakes for callers, one new real-Git file for the race and the old folder. No exact wording | Beck |

## Not adopted, and why

- **Treat a retried claim as new, by time or by adding found claims to `finish`** (Martin, Kleppmann, SRE). The contract's table lets this session's own claim go on before the seal. The release waits for that claim, so it is a delay and not a hole. Clocks of two machines can't settle it. A refusal that keeps the claim names `claim release`.
- **Refuse unread only when a release was known** (SRE). The contract names the integration branch too, and a release can be newer than the copy.
- **Withdraw for any joined spec when the read failed** (Kleppmann). Same line of the contract, the other way.
- **Refuse any shared branch whose PR merged, also with nothing left to continue** (Kleppmann). `pr open` allows a second PR from such a branch (`pr/actions/next-pr.ts`). While the release exists the old branch is protected. Afterwards today's behavior stays.
- **Ask the local copy before reserving** (SRE). The path after the push cleans up anyway.
