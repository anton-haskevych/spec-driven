---
date: 2026-12-25
lens: craft
slug: work-kinds
brief: product-brief.md
---

# Craft recon — work kinds

*Source of record — do not edit. Distilled into the spec by `/spec create`.*
Paths under `skills/spec/tools/`.

## Naming and placement
- The value type goes in `core/`, next to and shaped like `core/gate.ts` (const list, type, guard, a comment per value). `hub/` may import only `core/`.
- Read it as `gate` is read: `plan/docs/phase-doc.ts:82` (record), `core/spec-state.ts:87` (files).
- Never a bare `kind`: it already means worker kind (`crew/rules/crews.ts:83`), question kind, tag kind, record document type (`plan/kinds.ts`). `task` and `live` are also taken (checkbox and no-code phase; fresh read, claim status, page square).

## Fixtures
- Reuse: `tests/record-factories.ts` (`phaseDoc`, `cardDoc`, `joinedDocs`), `tests/factories.ts` `phaseState`, `tests/pr-factories.ts` `phasedSpecFiles`, `tests/fake-record.ts`, `tests/board-factories.ts`, `tests/page-fixture.ts`, `tests/close-facts.ts`, `tests/crew-choices.ts`.
- Change: `specFixture` passes only id, done and deployed (`board-factories.ts:34`); `WorkedPhase` in `close-facts.ts:5` knows nothing about code.
- Missing: the crew simulator never plays a no-code phase; no test shows that an unknown phase field survives an older writer.
- Extend, don't add: `task-phases.test.ts`, `plan-docs.test.ts`, `card-docs.test.ts`, `completion.test.ts`, `card-attention.test.ts`, `board-render.test.ts`, `portfolio.test.ts`, `close-plan-facts.test.ts`.

## Extract
- The twice-written finished stages (`board/card-rows.ts:7`, `page/phases.ts:7`) into `plan/phase-stage.ts`, with "finished" and "live" as two answers.
- A new phase fact passes through ten rewrite points (state-source, join, record-plan, split ×2, set ×2, add, revision history, intents, template). `split` already loses `gate`.

## Don't extract
- The `!phase.code` reads into one predicate. They ask four questions: gets a PR, a crew may run it, how a tick is proven, when it is finished.
- `phaseFinished`, `phaseDocDone` and `isFinished` into one.

## Decisions for create
- The name of the field, and whether `code: false` stays readable as "no code, kind not said".
- How a mixed phase is caught: refused, or warned about by the doctor.
