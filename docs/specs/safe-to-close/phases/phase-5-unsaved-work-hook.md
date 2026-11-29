---
needs: [2]
pr: A
---

# Phase 5 — Stop hook for unsaved work, every session

**Goal:** A plugin-wide Stop hook tells any session — with or without `/spec` — to finish the close step when its tree holds spec docs or commits no remote has.

**Outcome:** Even a plain session that edited a spec doc can't quietly end with it only on this machine · small: one hook, the plugin's first `hooks.json` · risk: it runs after every reply in every repo — exits before git when there is no `docs/specs/`, local refs only, speaks once per state.

**Files to touch:**
- `hooks/hooks.json` (new, plugin root), `skills/spec/tools/hooks/unsaved-work.ts` (new)
- `README.md:107` (plain sessions now get this one hook)
- tests: `hooks-unsaved-work.test.ts` (new, plain), a `hooks.json` wiring pin (split from `skill-wiring.test.ts`)

## Implementation guidance

technical.md → *`T/hooks/unsaved-work.ts`*; Anton chose every session (2026-11-28: automatic "whenever some of the documents owned by the spec plugin are edited"). Mirror `hooks/lesson-recall.ts` (pure response, injected memory, fail-open main) and ralph-loop's `hooks/hooks.json` shape.

Cheap path first: no `docs/specs/` under `findProjectDir(payload.cwd)` → exit 0 without spawning git; `stop_hook_active` → exit 0. Then two git calls on this tree only. Speak with Stop `decision: "block"` and the design.md message, once per state (sorted paths + ahead count), and not while the newest change is under 2 minutes old.

## Deliverables

- [ ] Pure `unsavedResponse(facts, memory, now)`: silent clean, silent under 2 minutes, speaks once per state, silent on `stop_hook_active`; tests with `gitStub`
- [ ] `hooks/hooks.json` + thin main (no `docs/specs/` → no git); wiring pin that the script exists and uses `${CLAUDE_PLUGIN_ROOT}`
- [ ] README.md:107 and SKILL.md *Tools* describe the hook

## Phase-local notes

Probed 2026-11-28 (wave 2): plugin `hooks.json` hooks fire in every session from the first turn; frontmatter hooks only after `/spec`. A new hook only runs after release (ledger `gotcha-session-runs-the-cached-plugin-not-the-branch`).
