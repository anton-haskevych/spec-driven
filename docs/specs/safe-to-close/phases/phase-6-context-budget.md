---
needs: []
pr: B
---

# Phase 6 — Context budget hook (500K / 700K)

**Goal:** Inside `/spec`, a hook reads the session's context size after each tool call, warns once at 500K tokens and insists from 700K, and the stopping rule treats it as a stop signal.

**Outcome:** Anton stops watching the counter: a long session hands off on its own before quality drifts · small: one hook and a parser · risk: a wrong count — read from the transcript's last assistant line, silent when no usage is found.

**Files to touch:**
- `skills/spec/tools/hooks/context-budget.ts` (new), `skills/spec/tools/sessions/usage.ts` (new), `skills/spec/tools/core/session-state.ts` (new, from `plan/plan-version.ts:34–80`; `hooks/lesson-recall.ts:38–53` moves onto it)
- `docs/specs/spec-loop-automation/ledger/decision-no-context-nudge.md` + its INDEX row, `design.md:42`, `technical.md:111`
- `skills/spec/SKILL.md` frontmatter (+ PostToolUse `*`), *Session lifecycle* (:93)
- `skills/spec/execute.md` §8 (:149)
- tests: `hooks-context-budget.test.ts` (new), `sessions-transcript.test.ts` builders, `skill-wiring.test.ts:37–43` hook list

## Implementation guidance

technical.md → *`T/hooks/context-budget.ts`*; ledger `decision-context-nudge-returns`. Read the transcript from the end in growing chunks (256 KB → 1 MB → 4 MB; a 700K session's file is ~6 MB, and one screenshot result line can exceed 256 KB), drop each chunk's first cut line, skip zero-usage synthetic lines, take the last assistant line's `input_tokens + cache_creation_input_tokens + cache_read_input_tokens`; one API message repeats over several lines, so never sum. Skip subagents (`agent_id`). Memory `{ warned, calls, insistedAt }` is written atomically (parallel tool calls run the hook concurrently). Match the sibling frontmatter hook command string (SKILL.md:11–20, `2>&1`).

PR B stays independent (no edge): its SKILL.md frontmatter and wiring-pin edits are small; whichever PR lands second merges main.

execute.md §8: delete "You cannot measure your own token usage, so don't try"; add the hook's message as a stop signal at the next clean boundary. A resumed session (`--resume`) has no frontmatter hooks until `/spec` runs again — say so in SKILL.md.

## Deliverables

- [ ] `sessions/usage.ts` `lastContextTokens(read)`: growing tail chunks 256 KB → 1 MB → 4 MB, cut first line and zero-usage lines skipped, repeated `message.id` not summed, no usage → undefined; tests incl. a last line over 256 KB
- [ ] `core/session-state.ts` (`sessionStateFile` + `writeAtomically` from plan-version.ts; lesson-recall moves onto it) and pure `budgetResponse(tokens, memory)`: silent < 500K, warns once ≥ 500K, insists ≥ 700K every 10th call, silent for subagents; tests
- [ ] SKILL.md frontmatter registers it; wiring list updated
- [ ] execute.md §8 and SKILL.md *Session lifecycle* name the hook as a stop signal; old "cannot measure" line gone; wiring pin
- [ ] spec-loop-automation: `decision-no-context-nudge` marked superseded (entry + INDEX row) and its design.md:42 / technical.md:111 lines fixed
