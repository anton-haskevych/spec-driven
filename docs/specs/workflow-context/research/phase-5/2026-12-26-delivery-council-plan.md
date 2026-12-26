# Phase 5 persona council on delivery (2026-12-26)

Scope covers two startup paths and the commands they share. The architecture reviewer owned coherence, layers and maintainability. The startup reviewer checked contracts, worker restrictions and failure modes. The test reviewer checked clean code, Markdown and whether fixtures reach the actual callers. All three inspected the source first, then the phase and adjacent notes. Opinions only.

## Verdicts

| Question | Architecture | Startup | Tests |
| --- | --- | --- | --- |
| Who selects? | Producers, with a per-call signal | Keep hold and worker evidence separate | Use the signal on ordinary list even with a warning |
| What can escape the first test? | Dropped crew forwarding | Ready worker missing required documents | Canned dispatch and reversed interpolation |
| Proceed? | Correct two gaps | Correct startup stops | Strengthen caller checks |

## Adopted

| Working plan and first checks | Evidence |
| --- | --- |
| Extend the real review transition with exact ordered paragraphs before verbose taxonomy and a provisional route. Check the alias and invalid override, plus raw context and real dispatch. Extract plain opening paragraphs from the active guide, validating malformed and decoy cases separately. | Test reviewer, tests/codex-entry.test.ts:109–148 and tests/workflow-parity.test.ts:60–62 |
| Pass an optional onWorkflow(mode) from entry through runForSession to the existing producers. No signal for reports or refusals. Keep a route provisional, and distinguish ordinary list with warning from a completed local result. Keep reviewer capacity and gap text. | All reviewers, dispatch.ts:139–150 and runtime/codex/entry.ts:13 |
| Exercise stopped and healthy packs before wiring selection. Preserve retained bytes and unrelated handoffs. Use structured worker startup and existing readiness, park, stale, phase, reference and playbook facts. Keep brief-only results limited. | Startup and architecture, context/worker-startup.ts:69–88 and tests/context-startup.test.ts:133–185 |
| Exercise a paused successor and late arrival through the Codex entry and crew dispatcher. Keep the one briefing. Claude still obtains it later. Test actual shell blocks before reordering. | Architecture and tests, commands/crew.ts:15 and tests/skill-hook-wiring.test.ts:30–51 |
| Run the normal numbered review on a new isolated candidate after verification. | Phase 5.4 |

## Not adopted, and why

No outstanding objections. Keep the scope of a required handoff separate from the optional notes of unrelated phases (context/in-flight.ts:31–43).
