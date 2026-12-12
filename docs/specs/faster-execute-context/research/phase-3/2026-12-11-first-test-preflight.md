# Phase 3 preflight · 2026-12-11

## Findings that change the plan

1. A whole-file match can pass even if only one route gets a proposal. Both alternatives end before the estimate in `skills/spec/execute.md:76–87`. Scope the first check to that common text and check the later steps separately.
2. The task fixture in `skills/spec/tools/tests/context-command.test.ts:116–122` proves the pack's instruction. Demonstrate the actual bypass with a task deliverable and evidence as well. The no-recon branch at `execute.md:66,231` precedes all new requirements.
3. The existing order test in `skill-wiring.test.ts:141–155` checks only review order. Use the disposable example from recon to see what failed, including invalid runs. No new guard or harness dependency.

## Clean Code against the workflow

| Rule | Verdict | Consequence |
|---|---|---|
| Names | Bites | Use assertion consistently in execute §§2–6. |
| Functions | Bites | Keep section checks small in skill-wiring.test.ts. |
| Comments | Inert | |
| Objects and data | Inert | |
| Errors | Bites | Distinguish discovery from failure at execute.md:133. |
| Boundaries | Inert | |
| Tests | Bites | Run the reviewed check before editing execute.md. |
| Classes | Inert | |
| Simple design | Bites | Preserve the three outputs at execute.md:79. |

## Clean Architecture against the workflow

| Rule | Verdict | Consequence |
|---|---|---|
| Dependency direction | Bites | Keep policy in execute.md, independent of the explorer. |
| Circles | Inert | |
| Boundary data | Bites | Pass the same note at execute.md:100,107. |
| Humble object | Inert | |
| Policy and detail | Bites | Keep Bun commands in the example, outside generic §2. |
| Cohesion | Bites | Keep the estimate with recon in §2. |
| Coupling | Inert | |
| Screaming architecture | Inert | |
| Outer tests | Bites | Read execute.md through the existing file fixture. |

## SOLID against the workflow

| Rule | Verdict | Consequence |
|---|---|---|
| SRP | Bites | The synthesizer proposes in §2. Reviewers challenge in §3. |
| OCP | Bites | The shared estimate also covers another exploration provider. |
| LSP | Inert | |
| ISP | Bites | Task phases skip at execute.md:66. |
| DIP | Bites | No runner-specific dependency in §6. |

DDD skipped. This instruction change adds no domain model.

## Amendments

1. Check placement after both branches and the transfer through review, decomposition and Red. Keep the existing approval and per-commit gates.
2. Exercise a real task artifact and negative controls in disposable fixtures. Use the existing reviewed-assertion decision. No new durable rule emerged.

## Defaults applied

Use the existing wiring file and trim adjacent prose to respect the size limits.

## Forks for you

None.
