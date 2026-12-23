# Phase 9 — Sessions hear what concerns them

**Goal:** A session is told about changes to its spec, to specs it needs, and messages to it, wherever it runs.

**Outcome:** you no longer carry news between sessions: a spec learns by itself that what it waited for has landed. Low risk.

**Files to touch** (under `skills/spec/tools/` unless noted):
- `hooks/hub-news.ts`, `hooks/after-step.ts`, `sessions/news-rules.ts` (new), `hooks/context-budget.ts`, `crew/wait-scope.ts`, `hooks/hooks.json`, `codex-hooks/hooks.json`, `skills/spec/SKILL.md` (frontmatter)
- `hooks/plan-changed.ts`, `hooks/codex.ts`, `plan/plan-version.ts`
- `commands/phase/overseer-notice.ts`, `context/board-lines.ts`

## Implementation guidance

Follow `technical.md` §4. Which events concern a session is a plain function, taken out of `decisionScope` (`crew/wait-scope.ts:33`) so that `crew wait` and the hook give the same answer: its spec and phase, the specs in its `needs`, its claims, messages addressed to it. Test that function, and keep the hook thin.

Move the session's place in the list only after the text was printed. A repeat is fine, a miss is not.

Write plain facts, no commands. Text that sounds like a system order can be ignored by the model as an injection.

Changing the Codex hooks means Anton has to trust them again. Do that once, in this phase.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

- A hook costs about 40 to 90 ms per call, nearly all of it process start. Keep it to one process per step: the context budget already starts one after every tool call, so run both in it. Its reminder counts calls and needs adjusting.
- `ROADMAP.md` rules out a `SessionStart` hook. This phase needs one, so change that line with the reason.
