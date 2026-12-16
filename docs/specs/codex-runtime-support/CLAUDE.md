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

**Use the live board for tasks, claims and handoffs.** The spec joined on December 15. The [progress file](progress.md) and [earlier notes](in-flight/phase-6.md) preserve history. Check the [release record](pr-opening.md#spec-state) before choosing a package.

**Next recommended work is [Phase 6](phases/phase-6-compatibility-gates.md).** Verify the selected installation before repeating the named crew run on Desktop and CLI. Keep live Claude Code testing deferred.

[6a](research/phase-6a/2026-12-15-6a.4-results.md) verified planning and recovery. The 2.93.4 candidate fixes a validation error after board creation in 2.93.3. Check the release record before assuming that fix is installed. [6b](research/phase-6b/2026-12-15-ordinary-work-results.md) verified Codex review and continuation. Use [one implementation owner](design.md#one-session-worker-contract).

Read the authored parent guide at `~/IdeaProjects/claude-plugins/CLAUDE.md`. In phase files, bare mode filenames and `tools/` are relative to `skills/spec/`. Paths starting with `skills/`, `agents/`, `hooks/`, a dot directory or `scripts/` are repository-relative.

| Question | Source |
|---|---|
| What are we promising? | [Product brief](product-brief.md) and [design](design.md) |
| What is ready? | Live board and the [current pickup guidance](#start-here) |
| How does it work? | [Contracts](technical.md), [code map](code-map.md) and [ledger](ledger/INDEX.md) |
| What must pass? | [Workflow inventory](workflow-parity.md) and [PR checks](pr-opening.md) |

## Starting evidence

The [workflow inventory](workflow-parity.md) and [release history](pr-opening.md) retain prior checks. The [original isolated pilot](research/phase-2/2026-11-09-final-combined-acceptance.md) protected early adoption. Apply the [compatible writer decision](ledger/decision-compatible-writers.md) when sharing work. Phase 5 remains withdrawn. Native hosts own updates.
