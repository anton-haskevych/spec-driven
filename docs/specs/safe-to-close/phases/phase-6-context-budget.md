---
needs: []
pr: B
---

# Phase 6 — Context budget hook (500K / 700K)

**Goal:** Inside `/spec`, a hook reads the session's context size after each tool call, warns once at 500K tokens and insists from 700K, and the stopping rule treats it as a stop signal.

**Outcome:** Anton stops watching the counter: a long session hands off on its own before quality drifts · small: one hook and a parser · risk: a wrong count — read from the transcript's last assistant line, silent when no usage is found.

**Files to touch:**
- `skills/spec/tools/hooks/context-budget.ts` (new), `skills/spec/tools/sessions/usage.ts` (new)
- `skills/spec/SKILL.md` frontmatter (+ PostToolUse `*`), *Session lifecycle* (:93)
- `skills/spec/execute.md` §8 (:149)
- tests: `hooks-context-budget.test.ts` (new), `sessions-transcript.test.ts` builders, `skill-wiring.test.ts:37–43` hook list

## Implementation guidance

technical.md → *`T/hooks/context-budget.ts`*; ledger `decision-context-nudge-returns`. Read only the transcript's tail (256 KB; a 700K session's file is ~6 MB), drop the first cut line, take the last assistant line's `input_tokens + cache_creation_input_tokens + cache_read_input_tokens`; one API message repeats over several lines, so never sum. Skip subagents (`agent_id`).

execute.md §8: delete "You cannot measure your own token usage, so don't try"; add the hook's message as a stop signal at the next clean boundary. A resumed session (`--resume`) has no frontmatter hooks until `/spec` runs again — say so in SKILL.md.

## Deliverables

- [ ] `sessions/usage.ts` `lastContextTokens(tail)`: last assistant usage, cut first line skipped, repeated `message.id` not summed, no usage → undefined; tests
- [ ] Pure `budgetResponse`: silent < 500K, warns once ≥ 500K, insists ≥ 700K every 10th call, silent for subagents; tests with an injected memory dir
- [ ] SKILL.md frontmatter registers it; wiring list updated
- [ ] execute.md §8 and SKILL.md *Session lifecycle* name the hook as a stop signal; old "cannot measure" line gone; wiring pin
