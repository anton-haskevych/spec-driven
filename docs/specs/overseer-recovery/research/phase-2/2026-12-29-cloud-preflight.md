# Phase 2 cloud preflight

## Findings that change the plan

- At 4aaa96d8, crew/read-landed-work.ts:108–109,145 accepts any merged delivery and skips missing final PRs. Preserve a finished producer as a wait even if its lane has no worker. Otherwise crew/at-work.ts:39–53 loses that dependency.
- plan/lane-delivery.ts:57–59 reads two snapshots. Use the published layout and branch identity from one read for the fallback too. crew/actions/launch-cloud.ts:32–48 has a claim between objection and publish and a brief before cut. Recheck at both boundaries.
- plan/merge-proof.ts:99–120 may fetch. Only the foreground continuation can use that reader for recovery. A local history lookup and containment suffice on a tick.

## Engineering principles against resume

Keep delivery credit pure, record and Git reads below commands, and scheduling policy in crew. The writer already validates the unchanged snapshot at plan/ops/continue-branch.ts:30–33. Reuse it. tests/runtime-boundaries.test.ts:139 checks imports only. Caller assertions must check placement and ownership.

## Amendments

1. Start with tests/release-credit.test.ts:181–193 without membership. Check B itself. Split the fixture before growing the 237-line file.
2. Keep a scoped observation separate from PR layout. Use crew/rules/heard.ts:43–57 for the notice independently of the hold.
3. Exercise both ticks, placement and handoff. Keep new replay code outside the 248-line Git entry.

## Defaults applied

Use local evidence for scheduling and the existing owner for publication.

## Forks for you

None.
