# Phase 1 preflight

## Findings that change the plan

Paths start at skills/spec/tools/. The existing phase remains accurate.

1. plan/state-source.ts:73–94 knows when a phase is joined even without prose. Preserve that fact on PhaseState so all render callers see it. commands/context.ts:125 must keep the existing native refusal.
2. context/packs.ts:109–115 can reprint a huge question outside the whole-note budget. Keep a bounded park signal when the answer cannot fit. plan/phase-notes.ts:28–40 needs a recovery description even without a base note.
3. tests/context-command.test.ts:145–171 proves a size bound for two sections only. Verify the envelope and an early recovery instruction under simultaneous pressure. tests/context-rendering.test.ts:8–40 currently expects the missing name to vanish. Replace that assertion with the new contract.

## Clean Code

| Rule | Verdict | Consequence |
|---|---|---|
| Names | Bites | In context/packs.ts distinguish linked bodies from delivered rows. |
| Functions | Bites | Keep the typed cut out of executePack. |
| Comments | Inert | |
| Data and objects | Bites | Use PhaseState as supplied. |
| Errors | Bites | Preserve read failures at context/references.ts:10. |
| Third party boundaries | Inert | |
| Tests | Bites | Exercise ledger overflow through executePack before edits. |
| Classes | Inert | |
| Simple design | Bites | Reuse the priority rule in ledger-scope.ts:36. |

## Clean Architecture

| Rule | Verdict | Consequence |
|---|---|---|
| Dependency direction | Bites | Keep plan/state-source.ts free of display policy. |
| Circles | Bites | commands/context.ts loads, context/packs.ts formats. |
| Plain boundary data | Bites | Retain strings in PackReferences. |
| Humble edge | Bites | Keep diskReader at the command. |
| Policy and detail | Bites | phase-notes.ts owns note composition. |
| Cohesion | Bites | Keep aggregate and standalone limits in playbook/render.ts. |
| Coupling | Bites | Avoid importing the doctor into packs.ts. |
| Screaming architecture | Bites | Name ledger-block.ts by section. |
| Outer tests | Bites | Use tests/context-fixture.ts for pack boundaries. |

## SOLID

| Rule | Verdict | Consequence |
|---|---|---|
| SRP | Bites | Doctor and lesson authors depend on parseIndexRows, agents need diagnostics separately. |
| OCP | Bites | New bullet styles surface through core/ledger-index.ts. |
| LSP | Inert | |
| ISP | Bites | Keep record ports out of PackInput. |
| DIP | Bites | Reuse ReadSpecFile at context/references.ts:10. |

## DDD

| Rule | Verdict | Consequence |
|---|---|---|
| Language | Bites | Use the four delivery labels from technical.md in executePack. |
| Entity vs value | Bites | Preserve LedgerRow through selection. |
| Invariants | Bites | fitWhole owns the handoff cut. |
| Aggregates | Inert | |
| Cross-aggregate rules | Inert | |
| Repositories | Inert | |
| Factories | Bites | Reuse tests/record-factories.ts:15. |
| Services vs policies | Bites | Keep rowsForPhase authoritative. |
| Events | Inert | |
| Shared kernel | Bites | Preserve core/ledger-index.ts:15 callers. |
| Translation | Bites | Keep plan/state-source.ts responsible for record translation. |
| Wire language | Bites | Keep commands/context.ts:179 pack boundaries. |
| Specification | Bites | Preserve playbook/playbooks.ts:40 selection. |
| Purity | Bites | Test executePack after removing inputs. |

## Amendments

1. Carry the joined phase source and effective handoff description through existing loaders. Stop on unresolved live content. Avoid a second plan read.
2. Budget recovery inside bounded lists and use a whole-row map cut. Retain direct lookup of the named playbook even with a crowded doctor.
3. Test combined truncation separately from the heavy regression. Keep the existing fast gate and run bun check.

## Defaults applied

Use concise per-section labels with recovery before long content. Use an explicit stop for effective record content that has no reliable locator.

## Forks for you

None. Existing decision-effective-sources covers the durable rule.
