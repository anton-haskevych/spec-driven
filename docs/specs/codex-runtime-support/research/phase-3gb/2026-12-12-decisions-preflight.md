# Personal preflight · 3gb · 2026-12-12

## Findings that change the plan

1. The named files alone cannot reach controlCrew. runtime/codex/crew-entry-control.ts:295–337 omits observers and pins the board. Separate selection and confirmation before extending the 339-line controller. Preserve its drift check. Pass active decisions only on a confirmed scheduling pass, never delivery-only.
2. crew/managed-worker-question.ts:104–130 verifies the original human answer. Keep it intact. Use questions/plans.ts:86–96 with ifVersion and a separate overseer actor under a fresh authority check. No queued fallback. A reply recorded on the board wins.
3. runtime/codex/crew-registry-read.ts:105–121 hashes the whole run. Preserve run identity with conditional per-question run receipts beside the existing confirmations (crew-entry-control.ts:202–211). Reserve delivery before transport outside the lease. Only matching verified delivery starts time. Hold uncertain or changed evidence.
4. plan/ops/split.ts:17–48 does not transfer dependents. Keep blocked task and its consumers on the original ID. Split only independent work at a safe boundary. Test through the actual plan writer and scheduler with real dependencies. Never transfer a live claim.

## Clean code

| Rule | Verdict | Consequence |
|---|---|---|
| Names and distinctions | Bites | Distinguish intervention from native approval in worker-decision.ts:34 |
| Functions, side effects, cohesion | Fix here | Separate inspection from controlCrew:253 and keep managedCheck:138 read only |
| Comments, data, errors | Bites | Explain run pin, use Result and holds as in managed-tick.ts:159 |
| Boundaries and tests | Bites | Exercise controlCrew and scheduleWorld with tests/fake-record.ts:20 |
| Simple design | Bites | Reuse answerPlan:86 and existing reservation |
| Classes | Inert | |

## Clean architecture

| Rule | Verdict | Consequence |
|---|---|---|
| Dependency direction, circles, plain data | Bites | Host above crew/managed-tick.ts:34. Decision policy consumes values only |
| Humble objects and details | Bites | RecordPort and delivery at boundary, record/write.ts:26 |
| Cohesion, coupling, names | Bites | No crew import of runtime/codex/worker-decision.ts:34 |
| Tests outside | Bites | tests/crew-entry-fixture.ts:9 records the native edge |

## SOLID

| Rule | Verdict | Consequence |
|---|---|---|
| SRP | Bites | Crew decides, runtime/codex/worker-lifecycle.ts:106 routes |
| OCP | Bites | A new host can use managedTick:184 |
| LSP | Bites | fake-record.ts:20 shares ref contract |
| ISP | Bites | No decision port required by managedCheck:138 |
| DIP | Bites | Inject clock and transport via ManagedTickPorts:34 |

## DDD

| Rule | Verdict | Consequence |
|---|---|---|
| Language, identity, invariants | Bites | managed-worker-question.ts:99 binding plus delegation revision |
| Aggregate, repository, consistency | Bites | Question version owns answer. Delivery and slot release separate, reservations.ts:65 |
| Factories, policies, pure specifications | Bites | Extend crew-entry-fixture.ts:9 and keep timing pure |
| Events | Inert | |
| Context, translation, wire | Bites | No native request objects in crew/pick.ts:38 |

## Amendments

First extract controller inspection with unchanged tests. Then challenge both the confirmed controller and repeat scheduleWorld ticks, fake record push races and dispatch replacement. The Git tripwire (tests/real-git/tripwire.ts:5–11) catches Git only. Audit child processes and keep writer-readiness-preload.ts unchanged.

## Defaults applied

Use run-bound receipts to preserve the pinned run. Keep blocked work on its original ID. No automatic answer forwarding.

## Forks for you

None. Existing blocker and authority decisions cover these constraints.
