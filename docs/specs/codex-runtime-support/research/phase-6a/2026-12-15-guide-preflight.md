# 6a.4 · Preflight for the guide check

## Findings that change the plan

1. The test with bare headings at `tests/ordinary-planning.ts:84,100` missed a failure on the installed path. Exercise the public file doctor before the first commit.
2. `plan/ops/field.ts:29–39` can change a field without changing plan version. `plan/read-plans.ts:65–75` overlays the local queue. A matching value or version alone cannot identify initial creation.
3. `hooks/spec-file-check.ts:61–64` already reads the local record. Use that read. Keep all checks for non-status fields and ordinary edits.

## Clean code

| Rule | Verdict | Consequence |
|---|---|---|
| Names | Bites | Describe the initial guide status. |
| Functions | Bites | Isolate the Git evidence check. |
| Comments | Bites | Explain why HEAD is still prep. |
| Objects | Inert | |
| Errors | Bites | Failed evidence cannot suppress a warning. |
| Boundaries | Bites | Use the existing runner and spec directory. |
| Tests | Bites | Require red on the installed workflow's exact symptom. |
| Classes | Inert | |
| Simple design | Bites | No receipt or registration change. |

## Clean architecture

| Rule | Verdict | Consequence |
|---|---|---|
| Dependencies | Bites | Keep both hosts on the shared validator. |
| Layers | Bites | Git belongs in spec-file-check. |
| Plain data | Bites | Keep field comparison pure. |
| Humble object | Inert | |
| Policy | Bites | Keep metadata validation and taxonomy. |
| Cohesion | Bites | Use the local plan source. |
| Coupling | Bites | Avoid a Codex adapter import. |
| Discoverability | Inert | |
| Tests | Bites | Extend existing caller coverage. |

## SOLID

| Rule | Verdict | Consequence |
|---|---|---|
| SRP | Bites | Keep the checker separate from publication. |
| OCP | Inert | |
| LSP | Inert | |
| ISP | Bites | Pass the minimum record fields. |
| DIP | Bites | Retain the injected runner. |

## Domain

| Rule | Verdict | Consequence |
|---|---|---|
| Language | Bites | Distinguish draft creation and later edits. |
| Entity | Inert | |
| Invariants | Bites | The board owns moved fields. |
| Aggregate | Inert | |
| Cross-aggregate | Inert | |
| Repositories | Inert | |
| Factories | Inert | |
| Services | Inert | |
| Events | Inert | |
| Context | Bites | No private pilot policy in the hook. |
| Translation | Inert | |
| Wire format | Inert | |
| Specification | Inert | |
| Pure assertions | Bites | Use the existing field diff. |

## Amendments

Limit the exception to a matching initial status on the creation commit with no previously committed progress. Check a conflicting field in the same interval and retain existing later-edit coverage.

## Defaults applied

Keep validation local and the record authoritative. No new approval or publication step.

## Forks for you

None.
