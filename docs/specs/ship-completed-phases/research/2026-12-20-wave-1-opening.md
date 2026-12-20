---
date: 2026-12-20
wave: 1
lens: implementation
slug: opening
brief: product-brief.md
---

# When can the crew open an integration PR?

*Immutable research snapshot. Source revision a58fd4d7, plugin 2.97.20. Paths start at skills/spec/tools unless marked otherwise.*

## Verified

The first two explorers followed the ordinary one-spec path from both ends. The overseer in `skills/spec/oversee-crew.md:170–182,290–358` waits for a final PR notice and assigns a babysitter. The Codex binding in `runtime/codex/ordinary-crew.ts:45–96,145–158` restricts opening to the assigned group and forbids a held worker from merging. Both hosts use the shared procedure.

- `pr/groups.ts:61–85` uses one default head for every integrating code phase. Independent groups have their own heads. The default group currently includes earlier deliveries and future work.
- `commands/crew/delivery.ts:24–59` examines published completion, questions, claims, reservations, workers and prior PRs. Any incomplete phase suppresses the notice. `context/babysit-pack.ts:32–47` independently tells the worker to stop.
- `pr/actions/open.ts:38–70,118–130` checks the branch and PR history and pushes the checkout. It has no corresponding phase check. `pr/actions/pr-text.ts:4–16` describes every phase supplied. `pr/actions/hold.ts:43–50` and `skills/spec/babysit.md:146–161` also use the phase list for review and delivery.
- `plan/pr-sync.ts:129–146` copies the default merge onto every unmerged lane and removes the shared destination. `pr/actions/gh-writes.ts:84–89` sends the method and head to GitHub with no branch deletion request. These are independent of remote branch retention.

## Reproduction

With the published-plan factories, phases 1 and 2 built and 3 through 5 untouched produced no delivery notice. The babysitter listed 3, 4, 5 as blockers. Giving phase 3 one checked item produced the identical refusal. Completing all five gave the normal final notice. An isolated Git repository with a simulated GitHub opener accepted the two-complete case at the command layer and described all five phases. The discrepancy explains why stepping around the babysitter loses safety.

## Reuse

Keep the named controller, default PR, ship policy, exact-head pre-PR checks, lookup and recovery. `tests/crew-tick-scope.test.ts:95–138` and `tests/context-babysit-pack.test.ts:30–45` cover final delivery and independent groups. Preserve those paths when nobody requested an interim release.

## Neighbors

The graph and guides identify three open neighbors. All are **related**. Their mechanisms are already present in this revision. None owns this requested release.

- `fast-reliable-crews` owns verified worker publication, recovery and transfer. Coordinate changes to delivery, handoff and targeted launch.
- `overseer-delivery` owns readiness prediction and revision publication. Extend the same decisions at dispatch. Its phase 3 already covers displaying a release loop.
- `safe-to-close` owns publication evidence and clean close. Preserve its checks when the destination changes.

The finished `oversee-one-spec`, `live-board` and `pr-babysit` explain the existing group, record and PR contracts. Other matches share broad skill text. No prerequisite, replacement or parent relation follows from sharing a file.

## Still open

What proves a phase is untouched when the worker has left? Can the same crew complete another PR after the branch disappears?
