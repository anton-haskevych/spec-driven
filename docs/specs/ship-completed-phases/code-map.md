# Code map for shipping completed phases

Use the phase entries for full edit lists. These are the decision points shared across phases. Keep host identity and Git calls in their adapters. Extract only the decisions touched by this change from the large crew, refill and continuation functions. Use typed inputs and small fixtures for the rules, with ordinary caller tests for publication, races and recovery.

## Introduced by this spec

| File | Role | Phase |
|------|------|-------|
| `skills/spec/tools/plan/delivery-history.ts` | Decides what a PR carried and which phases a merge proves. Extended for repeated releases | 1, 3 |
| `skills/spec/tools/plan/merge-proof.ts` | Git evidence, the write onto the phases, and which merges a waiting phase still owes | 1, 3 |
| `skills/spec/tools/plan/docs/delivery-doc.ts` | `delivery` on a PR document and `merges` on a phase | 1, 3 |
| `skills/spec/tools/plan/docs/release-checks.ts` | When a spec moves to the merge-wait layout | 1 |
| `skills/spec/tools/ready/board-graph.ts` | The start check: refuses only a loop another ship-alone choice avoids | 1 |
| `skills/spec/tools/crew/release-check.ts` | Loop and release follow-up lines a tick prints | 1, 4 |
| `skills/spec/tools/crew/plan-inspection.ts` | What the overseer last read of each phase, and which picks wait for a new reading | 1, 4 |
| `skills/spec/tools/commands/crew/direct.ts` | The overseer's own writes, including plan corrections before the start | 1, 4 |
| `skills/spec/tools/plan/revision/approvals.ts` | When a pending approval may follow its check | 1 |
| `skills/spec/tools/plan/ops/edit-guards.ts` | What a single phase command refuses | 1 |
| `skills/spec/tools/ready/release-graph.ts` | The one graph over completion, merge, deployment and shared files, across readable specs | 1 |
| `skills/spec/tools/ready/independent-groups.ts` | Which groups must ship alone, for the order display, previews and start | 1 |
| `skills/spec/tools/crew/rules/release-contents.ts` | What a candidate contains and what blocks it, as a plain function | 2 |
| `skills/spec/tools/crew/rules/release-hold.ts` | Who may start or push during a release, as plain functions | 4 |
| `skills/spec/tools/crew/rules/branch-changes.ts` | Whose each change on the shared branch is, as a plain function | 2 |
| `skills/spec/tools/crew/read-release-contents.ts` | `checkRelease`: board, claims, lanes and pinned tips for both rules | 2 |
| `skills/spec/tools/crew/read-branch-changes.ts` | The candidate in Git: commits, differing paths, merge replay | 2 |
| `skills/spec/tools/plan/record-push.ts`, `skills/spec/tools/plan/ops/branch-push.ts` | Queue and save who moved the branch | 2 |
| `skills/spec/tools/tests/release-repo.ts` | Fixture: a spec with lanes on a real origin, driven through merge-back | 2, 3a, 4a |
| `skills/spec/tools/plan/release-request.ts` | Reads the release request fresh, and writes it from 4a on. `startOf`: what kind of start a phase is | 4, 4a |
| `skills/spec/tools/plan/push-gate.ts`, `skills/spec/tools/plan/push-hold.ts` | The one check every push gets, from origin or from the board a queued change lands on. `sitsOn` says who the sitter is | 4, 4a |
| `skills/spec/tools/commands/claim-hold.ts` | Ask after a claim reached origin, and take it back | 4 |
| `skills/spec/tools/tests/release-hold.git.test.ts` | Fixture and replay: request against claim from two clones, every push at a closed branch, the gap after a merge | 4, 4a |
| `skills/spec/tools/pr/observe.ts` | Reads several PRs from GitHub and writes nothing | 3 |
| `skills/spec/tools/pr/actions/next-pr.ts` | When a branch whose PR merged may carry a second one | 3 |
| `skills/spec/tools/tests/release-credit.test.ts` | Fixture and replay: lanes A, B, A, C, A over three squash-merged releases, no Git | 3, 3a |
| `skills/spec/tools/crew/join-release.ts` | Where the next branch starts, so old lanes merge cleanly after a squash | 3a |
| `skills/spec/tools/crew/kept-work.ts` | Names lanes with their own work and late pushes to the old branch | 3a |
| `skills/spec/tools/crew/rules/release-step.ts` | What has to happen next for a request. A PR decides first | 4a |
| `skills/spec/tools/crew/read-release-situation.ts` | Gathers what that rule needs: request, PR, contents, the PR's worker | 4a |
| `skills/spec/tools/commands/crew/advance-release.ts`, `skills/spec/tools/commands/crew/release.ts` | Takes the steps, for every tick and for `crew release` | 4a |
| `skills/spec/tools/plan/ops/release.ts`, `skills/spec/tools/plan/write-release.ts` | Every write to the request, straight to origin | 4a |
| `skills/spec/tools/crew/open-sealed-release.ts` | What `pr open` may create: exactly the seal | 4a |
| `skills/spec/tools/crew/merge-sealed-release.ts`, `skills/spec/tools/crew/review-launches.ts` | What the PR's worker may merge, and what a review says about the PR's current commit | 4a |
| `skills/spec/tools/tests/release-crew.ts`, `skills/spec/tools/tests/fake-github.ts` | Fixture: a crew on a real origin, as Claude or through the Codex entry, with a GitHub that remembers PRs, reviews and CI | 4a |
| `skills/spec/tools/tests/release-requested.git.test.ts`, `release-reviewed`, `release-resumed`, `release-codex` | Replays: request to second release, review, after the merge, and the mixed plan from wave 4 on Codex | 4a |

## Existing files touched

| File | Why we care | Ledger |
|------|-------------|--------|
| `skills/spec/tools/ready/delivery.ts` | Words the first loop, wait or pending approval from `release-graph.ts` | [Release proof](ledger/decision-release-evidence.md) |
| `skills/spec/tools/plan/revision/save.ts` | Reconcile the same scoped correction | [Replay](ledger/gotcha-delayed-completions.md) |
| `skills/spec/tools/crew/managed-tick-picks.ts` | Carry parked dependencies through admission | [Replay](ledger/gotcha-delayed-completions.md) |
| `skills/spec/tools/commands/crew/tick.ts` | Close-out, delivery and refill can share a tick | [Release proof](ledger/decision-release-evidence.md) |
| `skills/spec/tools/commands/merge-back.ts`, `skills/spec/tools/commands/push.ts` | Save whose work each push brought onto the integration branch | [Hub](ledger/decision-fit-the-hub.md) |
| `skills/spec/tools/crew/read-landed-work.ts` | A shipped phase must still count as landed after a squash and a continuation | [Hold](ledger/decision-release-on-the-spec-document.md) |
| `skills/spec/tools/crew/wait-pr.ts` | Wakes the overseer when a held PR changes. Reads through `pr/observe.ts` | [Hub](ledger/decision-fit-the-hub.md) |
| `skills/spec/tools/plan/record-tick.ts` | A tick pushes the current branch too | [Publication](ledger/principle-protect-publication.md) |
| `skills/spec/tools/plan/pr-sync.ts` | Handle sightings without crediting untouched lanes | [Release proof](ledger/decision-release-evidence.md) |
| `skills/spec/tools/plan/ops/continue-branch.ts` | Archive membership and reset unfinished lanes | [Release proof](ledger/decision-release-evidence.md) |
| `skills/spec/tools/commands/crew/continue.ts` | Verify main and publish the next destination | [Publication](ledger/principle-protect-publication.md) |
| `skills/spec/tools/commands/claim.ts` | Ordinary admission can publish the checkout | [Publication](ledger/principle-protect-publication.md) |
| `skills/spec/tools/publish/merge-back.ts` | Protect integration before and after publishing docs | [Publication](ledger/principle-protect-publication.md) |
| `skills/spec/tools/pr/actions/open.ts` | Guard checkout push, create and promotion | [Publication](ledger/principle-protect-publication.md) |

## External references

- [Review and evidence](reviews/2026-12-20-release-boundaries.md) and [the hold and hub review](reviews/2026-12-22-release-hold-and-hub-fit.md)
