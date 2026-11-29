---
needs: [2]
pr: A
---

# Phase 5 — Stop hook for unsaved work, every session

**Goal:** A plugin-wide Stop hook tells any session, with or without `/spec`, to finish the close step when spec docs *it wrote* aren't on the remote.

**Outcome:** Even a plain session that edited a spec doc can't quietly end with it only on this machine · small: a recorder and a Stop hook, the plugin's first `hooks.json` · risk: it runs after every reply in every repo — exits before git when the session recorded no spec-doc writes, local refs only, speaks once per path set.

**Files to touch:**
- `hooks/hooks.json` (new, plugin root), `skills/spec/tools/hooks/spec-writes.ts` (new), `skills/spec/tools/hooks/unsaved-work.ts` (new)
- `core/session-state.ts` (from phase 6; if PR B hasn't merged yet, extract it here and whichever PR lands second keeps one copy)
- `README.md:107` (plain sessions now get these two hooks)
- tests: `hooks-unsaved-work.test.ts`, `hooks-spec-writes.test.ts` (new, plain), a `hooks.json` wiring pin (split from `skill-wiring.test.ts`)

## Implementation guidance

technical.md → *`T/hooks/spec-writes.ts`* and *`T/hooks/unsaved-work.ts`*; ledger `decision-close-scoped-to-session`. Anton chose every session (2026-11-28: automatic "whenever some of the documents owned by the spec plugin are edited"). Mirror `hooks/lesson-recall.ts` (pure response, injected memory, fail-open main) and ralph-loop's `hooks/hooks.json` shape.

The hook judges only what this session wrote: the recorder appends spec-doc paths from Write/Edit calls; the Stop hook exits before git when none are recorded or `stop_hook_active` is set. Then it checks only those paths (uncommitted, or in commits on no remote, with `commitsOnNoRemote`'s no-remote guard). Spec roots come from `specRoots`; `findProjectDir` falls back to `start`, so test for a root explicitly. No age gate (the last reply is when it must speak); once per sorted path set. The message is self-contained (absolute `${CLAUDE_PLUGIN_ROOT}` commands) and lets a session waiting on the user say so and stop. Bash-written files aren't recorded; accepted.

## Deliverables

- [ ] Pure `unsavedResponse(facts, memory)`: silent with no recorded writes, silent when saved, speaks once per sorted path set (no age gate), silent on `stop_hook_active`; tests with `gitStub`
- [ ] `hooks/spec-writes.ts` recorder (Write|Edit|MultiEdit|NotebookEdit under a spec root → session state file, no git) and `hooks/unsaved-work.ts` thin main (no recorded writes → no git; local refs only, no-remote guard); `hooks/hooks.json`; wiring pin that both scripts exist and use `${CLAUDE_PLUGIN_ROOT}`
- [ ] README.md:107 and SKILL.md *Tools* describe both hooks

## Phase-local notes

Probed 2026-11-28 (wave 2): plugin `hooks.json` hooks fire in every session from the first turn; frontmatter hooks only after `/spec`. A new hook only runs after release (ledger `gotcha-session-runs-the-cached-plugin-not-the-branch`).
