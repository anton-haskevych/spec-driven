# Phase 2 loading preflight · 2026-12-11

## Findings that change the plan

1. The earlier review predates exact native orientation. Preserve tools/context/packs.ts:43–61 and pilot-context.test.ts:24–47. A.4 in resume.md:50 still instructs the reader to reselect.
2. The same execute request shape serves read-only inspection (SKILL.md:169, tools/tests/context-command.test.ts:106–114). Reject missing hints, show explicit stops on inspectable completed or waiting phases and keep the genuine automatic path.
3. tools/tests/record-factories.ts:29–37 defaults to layout 1. Use the fields layout or the test will observe the file twice (tools/plan/read-plans.ts:86–89).

Paths start under skills/spec. House rules in principles.md favor typed inputs, pure renderers and focused tests. Existing routing tests at tools/tests/skill-wiring.test.ts:69–76,130–155 cover stale text and council order only.

## Clean Code

| Rule | Verdict | Consequence |
|---|---|---|
| Names and functions | Bites | Distinguish explicit selection from automatic in selectExecutePhase. |
| Comments | Inert | |
| Data | Bites | Pass lifecycle from specPack in plain data. |
| Errors | Bites | Return the existing selection failure shape on a miss. |
| Boundaries | Inert | |
| Tests | Bites | Mutate the disposable plan after orientation. |
| Classes | Inert | |
| Simple design | Bites | Remove the duplicate execute.md shortcut. |

## Clean Architecture

| Rule | Verdict | Consequence |
|---|---|---|
| Dependencies and circles | Bites | Keep graph reads in commands/context.ts. |
| Boundary data | Bites | PackInput carries only the needed value. |
| Humble object and policy | Bites | Use readySet and hasFinishedStatus before rendering. |
| Component cohesion and coupling | Bites | Keep lookup beside selectExecutePhase without a new runtime dependency. |
| Screaming architecture | Inert | |
| Outer tests | Bites | Observe contextPack through existing fixtures. |

## SOLID

| Rule | Verdict | Consequence |
|---|---|---|
| SRP | Bites | native-entry owns transport, resume owns reading, execute owns claims. |
| OCP | Bites | Let graph/nodes own future terminal statuses. |
| LSP | Inert | |
| ISP | Bites | No full SpecNode in packs. |
| DIP | Bites | Reuse PlanReadDeps for the record seam. |

## Domain

| Rule | Verdict | Consequence |
|---|---|---|
| Language | Bites | A picked phase may be inspection only. |
| Entities and values | Inert | |
| Invariants | Bites | Preserve the original consent at execute.md:56–58. |
| Aggregate and cross-aggregate writes | Inert | |
| Repositories | Inert | |
| Factories | Bites | Set layout in specDoc. |
| Policy | Bites | Keep readiness in ready/ready-set.ts:16. |
| Events | Inert | |
| Context and shared kernel | Bites | Preserve native command binding in runtime/workflow-capabilities.ts:73–77. |
| Translation | Inert | |
| Published language | Bites | Preserve pack boundaries and Picked for inspection. |
| Specification | Inert | |
| Pure assertions | Bites | Test selection separately from prose. |

## Amendments

1. Use existing exact pilot selection, surface effective status independently and test a status-only edit against an unchanged guide.
2. Keep consent and invalidation in the shared procedure. Exercise real fixture reads separately from routing checks.

## Defaults applied

Use sibling test files. No new selector mode, cache or host switch.

## Forks for you

None.
