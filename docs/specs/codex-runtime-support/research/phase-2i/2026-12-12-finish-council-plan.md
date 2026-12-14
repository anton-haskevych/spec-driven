# Phase 2i · Board decision council · 2026-12-12

Scope covers native selection, private coordination, registered board publication and retained Git history. Three independent read-only Codex reviewers convened together before implementation. All returned. Inputs were the adjacent finish recon and owner preflight, phase entry, house rules and both source trees.

- contract reviewed runtime boundaries, layers and clean architecture.
- record reviewed domain invariants and maintainability.
- proof reviewed integration evidence, smells and clean code.

## Verdicts

| Question | contract | record | proof |
|---|---|---|---|
| Verdict | Approve with common verifier check | Conditional private approval | Approve with integration conditions |
| What hurts | Generic answer bypass | Projected actors disappear | Params fixture misses restart |
| What changes | Narrow native selector and lazy history | Reuse card target by ID | Compare root and page independently |
| What bites | Missing observed restart | Identical replacement question | Early refusal can mask broken history |

## Adopted

| Amendment | Verified basis relative to skills/spec/tools |
|---|---|
| Require prior evidence for ID in verifyAnswer. Validate ID, kind and optional pin and bind exact spelling without changing phase codes or managed target. | runtime/codex/board-decision.ts:83–87,111–149 and commands/managed-questions.ts:61–93 |
| Use BoardReaders for a lazy pinned history connection. Refuse absent injected history. Close after each read. | board-host.ts:20–40 and original question-request.ts:161–181 |
| Route cards before the general cap. Filter update flags, reuse registration and field rules, derive source defaults from the bound editor. | coordination-request.ts:91, card-source-preview.ts:29–78 and commands/card/edit.ts:45–62 |
| Preserve qualified actors and absence on legacy rows. Keep gates on the phase route. | questions/list.ts:16–22 and original registered-question.ts:42–77 |
| Exercise observed restart, changed message and version, lost reply, identical replacement, gate and card history through registered Git cases. Assert read paths, ref and queue. | planning-decisions-native.ts:71–85,128–171 and tests/board-command-fixture.ts:22–40,86–98 |

## Not adopted

No conflicting recommendations. Keep the original managed fixture as a regression and add the higher caller alongside it. No forks.
