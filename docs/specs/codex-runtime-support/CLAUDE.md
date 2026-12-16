---
created: 2026-11-08T19:10:00-08:00
updated: 2026-12-14T16:20:00-08:00
status: active
area: [agent-tooling]
domain: [runtime-integration]
scope: [feature, refactor]
related:
  - live-board: Shared plans, cards, sessions, questions and PR observations.
  - safe-to-close: Preserve local and remote evidence at handoff.
  - spec-board: Claims, session visibility and worktree occupation must remain correct across runtimes.
  - spec-spin-off: Keep terminal launch behavior while adding Codex launch support.
  - oversee-crew-spec: Add Codex lifecycle support without rewriting the existing crew policy.
  - spec-loop-automation: Reuse existing gates, release and agent-operated workflow conventions.
---

# Claude Code and Codex Runtime Support

Use either host for the same daily workflow. Carry the spec, project rules, review decisions, ownership and handoff across tools. Preserve Claude behavior and every current feature.

## Start here

**Next assignment: Phase 6.** [6b verification](research/phase-6b/2026-12-15-ordinary-work-results.md) completed the Codex continuation work. Anton selected Phase 6 next. Phase 6a remains independently open and may still appear first in automatic suggestions. Keep live Claude Code testing deferred.

**Start at [progress](progress.md#assignment-priority).** Version 2.90.0 introduced crew execution and handoff. Version 2.91.0 added planning in the project checkout. [2.92.0](research/phase-6/2026-12-14-release-2.92.0.md) recognized the calling Desktop chat for a crew lookup and isolated execution. Check the active installation before relying on that behavior. The [Phase 6 candidate](research/phase-6/2026-12-15-ordinary-start-results.md) reached the final review decision in a disposable project. Installed verification remains open.

Use [one owner](design.md#one-session-worker-contract) for the whole active workflow. Remove obsolete paths and low-value tests in the change that replaces them. The [handoff](in-flight/phase-6.md) distinguishes installed behavior, local changes and pending proof. Preserve historical phase IDs, existing file specs and boards. This port joined the board on December 15. Read the live board for current tasks and handoffs.

Read the authored parent guide at `~/IdeaProjects/claude-plugins/CLAUDE.md`. In phase files, bare mode filenames and `tools/` are relative to `skills/spec/`. Paths starting with `skills/`, `agents/`, `hooks/`, a dot directory or `scripts/` are repository-relative.

| Question | Source |
|---|---|
| What are we promising? | [Product brief](product-brief.md) and [design](design.md) |
| What is ready? | [Progress](progress.md) and the phase entries, or the record once joined |
| How does it work? | [Contracts](technical.md), [code map](code-map.md) and [ledger](ledger/INDEX.md) |
| What must pass? | [Workflow inventory](workflow-parity.md) and [PR checks](pr-opening.md) |

## Starting evidence

The [workflow inventory](workflow-parity.md) and [release history](pr-opening.md) retain prior checks. The [original isolated pilot](research/phase-2/2026-11-09-final-combined-acceptance.md) protected early adoption. Apply the [compatible writer decision](ledger/decision-compatible-writers.md) when sharing work. Phase 5 remains withdrawn. Native hosts own updates.
