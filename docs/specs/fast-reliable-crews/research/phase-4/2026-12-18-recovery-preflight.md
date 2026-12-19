# Phase 4 preflight

## Findings that change the plan

1. publish/snapshot.ts:97 can choose a previous snapshot from its subject. Successor evidence must independently establish the base and account for deletions, without changing publish-docs.
2. crew/retirement.ts:89 drops closing intent when the exact row remains. A lost reply needs persistent attempt evidence even after that reset.
3. runtime/codex/worker-activity.ts:20–50 proves exit, but completed file edits pass it too. An absent pickup record alone cannot prove bootstrap stopped. A title, brief or report cannot identify an uncertain launch.

## Clean Code against publication

| Rule | Verdict | Consequence |
|---|---|---|
| One responsibility | Bites | Separate inclusion from snapshot publishing and retain Git errors. |

## Clean Architecture against retirement

| Rule | Verdict | Consequence |
|---|---|---|
| Effect boundary | Bites | Manual check observes only. Tick rechecks ownership after host confirmation. |

## SOLID against host evidence

| Rule | Verdict | Consequence |
|---|---|---|
| Interface segregation | Bites | Expose narrow attempt evidence through the existing host. No daemon dependency in claims. |

## DDD against ordinary claims

| Rule | Verdict | Consequence |
|---|---|---|
| Identity | Bites | Keep the original claim and mirror with the attempt. A matching session alone can own a replacement. |

## Amendments

1. Check the assigned scope through a unique merge base and pinned destination. Test extra edits, conflicts, removals, wrong ancestry and unchanged refs.
2. Bind an ordinary claim receipt to the attempt at take and preserve a pending release before leased deletion. Check the original local bytes and remote identity again before each effect. Re-evaluate readiness after release.
3. Preserve launch-specific native evidence before dispatch. Require exact original input and a single terminated turn with no possible effect for bootstrap recovery. Preserve old rows without proof.
4. Extend the existing real Git fixture with a separate helper. The debt lock checks setup count, not recovery results. Assert effects directly.

## Defaults applied

Keep managed claims and publishing unchanged. Store attempt evidence beside pickup facts. Keep uncertain old assignments held.

## Forks for you

None.
