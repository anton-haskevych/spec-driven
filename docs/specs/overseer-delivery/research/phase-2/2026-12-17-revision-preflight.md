# Phase 2 revision preflight, 2026-12-17

## Findings that change the plan

1. plan/state-source.ts:29 and questions/read.ts:5 tolerate incomplete sources. Check planWriteProblem and question counts before using a snapshot. Challenge the first test with a contradictory frozen tick, then remove the board.
2. commands/managed-plan-edit.ts:65 protects approval targets by rejecting every move. Use exact task matches and explicitly relocate open questions. Never carry answered consent to changed work.
3. plan/ops/change.ts:35 validates each edit. Use the pure edit functions before one final validation so temporary edges never become visible.
4. record/write.ts:55 upgrades the board on ordinary writes. Guard new persistent fields when introduced without forcing unrelated plan migrations.
5. tests/real-git/tripwire.ts:4 excludes real Git cases. Test a lost reply on a fake record and publication at the actual Git boundary separately.

## Clean Code

| Rule | Verdict | Consequence |
|---|---|---|
| Names | Bites | fromPhase means exact source, unlike plan/ops/move.ts:19 |
| Functions, side effects | Bites | Separate commands/plan.ts I/O from preview |
| Comments | Inert | |
| Data structures | Bites | Pass JoinedPlan into edits |
| Errors | Bites | Report planWriteProblem before edits |
| Boundaries | Bites | PLAN_INTENTS reads untrusted fields |
| Tests | Bites | Assert board contents on refusal in fake-record |
| Classes | Inert | |
| Simple design | Bites | Reuse planJoin for file projection |

## Clean Architecture

| Rule | Verdict | Consequence |
|---|---|---|
| Dependency rule, circles | Bites | plan/ops cannot import commands |
| Plain data | Bites | Task and PhaseDoc carry identity |
| Humble object, policy | Bites | RecordPort owns remote I/O |
| Cohesion, coupling | Bites | Keep ranking outside persistence in board/rank.ts |
| Screaming architecture | Bites | Group revision logic under plan/revision |
| Tests | Bites | Exercise planCommand through JoinDeps |

## SOLID

| Rule | Verdict | Consequence |
|---|---|---|
| SRP | Bites | Agent sees view, writer checks authority |
| OCP | Bites | Add actions alongside commands/plan.ts:27 |
| LSP | Inert | |
| ISP | Bites | Show needs only PlanReadDeps |
| DIP | Bites | Use recordPortsOf and injected runner |

## Domain

| Rule | Verdict | Consequence |
|---|---|---|
| Language | Bites | Distinguish approval from completion in questions/gate.ts |
| Entity, value | Bites | Task identity is scoped to spec |
| Invariants, aggregate | Bites | specPlanProblems checks the final phase list |
| Cross-aggregate | Bites | writeRecord publishes one shared batch, separate stores need confirmed handoffs |
| Repositories | Bites | readPlansAt selects the source |
| Factories | Bites | tests/record-factories.ts:11 supplies real defaults |
| Policies | Bites | readySet owns blockers |
| Events | Inert | |
| Context, translation | Bites | planExport converts at the file boundary |
| Published language | Bites | Explicit edit names at commands/plan.ts |
| Specification | Inert | |
| Pure assertions | Bites | Compare input versions in every writeRecord attempt |

## Amendments

1. Build the view and revision on checked plan snapshots. Reject incomplete questions and preserve pending state.
2. Decode named changes into pure edits and track task destinations, history and questions. Validate only final plans. Apply ordering to each spec's existing ranked positions.
3. Recompute from checked inputs on apply. Check claims, source versions and actual publication. Stage mixed transfers with the destination held until source confirmation. Resume only outstanding writes.

## Defaults applied

Use the existing plan family with JSON for affected details and explicit source and destination fields. Keep creation unchanged.

## Forks for you

None.
