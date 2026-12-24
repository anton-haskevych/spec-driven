# Phase 8 — Two of Anton's skills come with the plugin

**Goal:** proof-showcase and widen-then-cut ship in the plugin.

**Outcome:** Taras and every cloud session get the two skills Anton uses most to prove and to simplify work.

**Files to touch:**
- skills/proof-showcase/ (new), skills/widen-then-cut/ (new)
- README.md
- skills/spec/tools/runtime/codex/candidate.ts, docs/specs/codex-runtime-support/workflow-parity.md: both list every skill

## Implementation guidance

Copy them from `~/.claude/skills`. They hold no personal paths. `widen-then-cut` calls `persona-council` by its bare name: use the
plugin's. `proof-showcase` needs a browser tool and must say so when there is none. Leave Anton's
personal copies alone: phase 8a removes them after the release.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

- Not a plain copy: neutral examples, a "Not proven" verdict, a reply that stands alone when no page can be published, and
  `widen-then-cut` stays out of a running `/spec` mode. Why: `research/phase-8/2026-12-23-two-shared-skills-council-plan.md`.
- Checked by loading the branch as a plugin: Claude (`claude -p --plugin-dir`) and Codex (a throwaway `CODEX_HOME`, `skills/list`)
  both list the two skills. Two unattended Claude runs did the right thing: no browser, and a plain one-line fix.
- Codex also reads `~/.claude/skills`, so it shows Anton's copy beside the plugin's until phase 8a.
