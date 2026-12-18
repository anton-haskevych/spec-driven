# Phase 2 host integration preflight, 2026-12-17

## Findings that change the plan

1. runtime/codex/ordinary-planning.ts:30 owns a creation-only request. Preserve it. Use ordinary-work.ts:51 for existing plans. A command tail cannot expand the named scope.
2. context/request.ts:49 treats additional names as a phase. Separate explicit additional specs for revisions without weakening the phase checks on unrelated commands.
3. commands/phase/task.ts:21 requires the reviewed wording for a joined correction. A revision must retain that binding.
4. tests/ordinary-commands.ts:16 uses a real packaged entry. A direct handler test alone misses authority. Add a denied request before the positive case and verify the original documents did not move.

## Clean Code

| Rule | Verdict | Consequence |
|---|---|---|
| Names | Bites | Use the same --also spelling on both sides of the request |
| Functions and effects | Bites | Keep ordinary-work.ts scope checks pure |
| Comments | Inert | |
| Data | Bites | Parse structured words from invocation.ts |
| Errors | Bites | Preserve ordinary-work.ts refusal |
| Boundaries | Bites | Use dispatch.ts:88 |
| Tests | Bites | Test the packaged alias |
| Classes | Inert | |
| Simple design | Bites | Keep one plan handler |

## Clean Architecture

| Rule | Verdict | Consequence |
|---|---|---|
| Dependency rule, circles | Bites | Native adapter authorizes, plan handler revises |
| Plain data | Bites | Use the preview as returned |
| Humble object, policy | Bites | Existing daemon fixture isolates host I/O |
| Cohesion, coupling | Bites | Leave assigned entry separate |
| Screaming architecture | Inert | |
| Tests | Bites | Verify pickup via a separate checkout |

## SOLID

| Rule | Verdict | Consequence |
|---|---|---|
| SRP | Bites | ordinary-work.ts owns caller scope |
| OCP | Bites | Add one case to scoped |
| LSP | Inert | |
| ISP | Bites | Limit plan edits to authorized modes |
| DIP | Bites | Reuse dispatch.ts and JoinDeps |

## Domain

| Rule | Verdict | Consequence |
|---|---|---|
| Language | Bites | Differentiate creation and revision in SKILL.md |
| Entities and identity | Bites | Bind requests to explicit spec names |
| Invariants, aggregate | Bites | plan/revision/save.ts checks preview identity |
| Cross-aggregate | Bites | Test two specs with one extra authorization |
| Repository | Bites | Use readPlansAt in every host |
| Factory | Bites | Reuse packagedFixture |
| Policy | Bites | Preserve ordinary-crew.ts isolation |
| Events | Inert | |
| Context and translation | Bites | Use ordinarySelection and scope locally |
| Published language | Bites | Keep public skill arguments unchanged |
| Specification | Inert | |
| Pure assertions | Bites | Compare persisted tasks with expected homes |

## Amendments

1. Permit whole-plan edits through ordinary update and review with original scope. No general crew, creation, pilot or phase-only revision permission.
2. Test denial, preview, checked save and fresh pickup from another checkout. Use the existing shared command for parity, with no Claude process.
3. Teach the shared skill when to use revisions and how to recover a partial delivery.

## Defaults applied

Authorize additional named specs in the original update request. Keep single operations and initial creation available.

## Forks for you

None.
