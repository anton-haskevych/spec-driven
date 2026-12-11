# Code map — Faster execution context

The [source findings](research/2026-12-11-wave-1-context.md) identify the starting points. Add load-bearing changes here as they ship.

## Introduced by this spec

| File | Role | Phase |
|---|---|---|

## Existing files in scope

These are review starting points. Confirm actual edits as each phase ships.

| File | Why we care | Ledger |
|---|---|---|
| `skills/spec/tools/commands/context.ts` | Composes the plan, selected phase, references and pack | [Sources](ledger/decision-effective-sources.md) |
| `skills/spec/tools/context/packs.ts` | Section budgets, ledger tail and orientation | [Sources](ledger/decision-effective-sources.md) |
| `skills/spec/tools/context/references.ts` | Stable inputs and missing documents | [Sources](ledger/decision-effective-sources.md) |
| `skills/spec/tools/context/ledger-scope.ts` | Live row filtering and priority | [Sources](ledger/decision-effective-sources.md) |
| `skills/spec/tools/core/ledger-index.ts` | Shared parser used by doctor and lesson insertion | [Sources](ledger/decision-effective-sources.md) |
| `skills/spec/tools/context/code-map.ts` | Scoped file rows | [Sources](ledger/decision-effective-sources.md) |
| `skills/spec/tools/playbook/render.ts` | Individual playbook limits | [Sources](ledger/decision-effective-sources.md) |
| `skills/spec/tools/plan/state-source.ts` | Joined prose, metadata and live tasks | [Sources](ledger/decision-effective-sources.md) |
| `skills/spec/tools/plan/phase-notes.ts` | Record notes and merged questions | [Sources](ledger/decision-effective-sources.md) |
| `skills/spec/tools/context/in-flight.ts` | Whole notes and fallback locations | [Sources](ledger/decision-effective-sources.md) |
| `skills/spec/tools/context/select-phase.ts` | Explicit hints and fallback picks | [Binding](ledger/decision-confirmed-target.md) |
| `skills/spec/native-entry.md` | Exact verified request and permitted operations | [Binding](ledger/decision-confirmed-target.md) |
| `skills/spec/resume.md` | Orientation, confirmation and shared checklist | [Binding](ledger/decision-confirmed-target.md) |
| `skills/spec/execute.md` | Entry, claim retries, recon and TDD | [Binding](ledger/decision-confirmed-target.md), [Test](ledger/decision-reviewed-assertion.md) |

## External references

- [Phase 4 integration boundary](../codex-runtime-support/phases/phase-4-native-workflow.md)
- [Project verification gates](../_playbook/gates.md)
