---
created: 2026-11-08T19:10:00-08:00
updated: 2026-12-12T03:45:00-08:00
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

[2.86.0](research/phase-2d/2026-12-12-release-2.86.0.md) recovers an existing paired checkout after both plugins change. Older sessions must drain before the one-time restart. Use the [compatible writer decision](ledger/decision-compatible-writers.md). Both hosts can [read published status](research/phase-2f/2026-12-11-published-status.md).

Nine of eighteen phases are complete. Phase 2d covers ownership and worktrees. Shared Codex writes stay disabled while [2e](in-flight/phase-2e.md) and [2f](in-flight/phase-2f.md) verify board changes and two-way execution. The [installed plan trial](research/phase-2e/2026-12-12-two-host-edits.md), [file handoff](research/phase-2f/2026-12-12-file-pickup.md) and [joined round trip](research/phase-6/2026-12-12-installed-workflows.md) used isolated projects and private builds.

## Earlier release checks

[2.85.0](research/phase-2d/2026-12-12-release-2.85.0.md) compared both installations. [2.81.0](research/phase-2d/2026-12-11-writer-checks.md) exercised ownership, [2.79.0](research/phase-6/2026-12-11-release-2.79.0.md) covered cleanup and page changes, and [2.78.0](research/phase-2d/2026-12-11-release-2.78.0.md) reserved detached cleanup before launch.

[2.77.0](research/phase-2d/2026-12-11-release-2.77.0.md) protects parked processes during cleanup. The [cutover review](research/phase-2d/2026-12-11-cutover-review.md) documents historical hazards.

See the [2.76.0 checks](research/phase-6/2026-12-11-release-2.76.0.md) and [ownership history](research/phase-2d/2026-12-12-ownership-history.md). The earlier controller handoff predates the current assignments and releases. Ordinary Claude Code resume loaded 2.72.0 during the [2.74.0 trial](research/phase-2d/2026-12-11-release-2.74.0.md). Group N passed for the tested pair on 2.86.0.

Version 2.76.0 rechecks worktrees during cleanup and preserves unknown or conflicting record edits. A compatible CLI alone does not protect against [older detached processes](research/phase-2d/2026-12-11-native-reentry.md). The partial work in [2e](in-flight/phase-2e.md), [3](in-flight/phase-3.md), [4a](in-flight/phase-4a.md), [4b](in-flight/phase-4b.md) and [6](in-flight/phase-6.md) leaves those phases open. The public Codex entry still refuses planning and review.

The later [private installed cycle](research/phase-4b/2026-12-11-installed-local-cycle.md) reached confirmed local pickup from a new idea. Public planning, review and shared Codex writes remain disabled. Check the [loaded hook paths](in-flight/phase-6.md) in a fresh session.

The [2.73.0 release checks](research/phase-4d/2026-12-11-release-2.73.0.md) cover independent local pickup and session identity. Recheck [progress](progress.md) before assigning work.

**Improve the next session on an existing spec first.** Follow [progress.md](progress.md) in order among ready phases. Phases 2b and 4c passed [2.72.0 release checks](research/phase-2b/2026-12-11-release-2.72.0.md). Next, verify compatible writers and protected worktrees in 2d before enabling board writes in 2e and shared handoff in 2f. Planning and full review follow in 4a and 4b. See the [dependency graph](design.md) and [decision](ledger/decision-deliver-value-incrementally.md).

For each new session, match the loaded plugin root and revision to the handoff. The [2.71.0 release checks](research/phase-4/2026-12-11-release-2.71.0.md) cover groups F and H on both installed hosts. The earlier [phase 2a](research/phase-2a/2026-12-11-installed-local-cycle.md) and [phase 4](research/phase-4/2026-12-11-installed-acceptance.md) checks used separate builds. Check the actual installation before relying on any of them.

Read the authored parent guide at `~/IdeaProjects/claude-plugins/CLAUDE.md`. In phase files, bare mode filenames and `tools/` are relative to `skills/spec/`. Paths starting with `skills/`, `agents/`, `hooks/`, a dot directory or `scripts/` are repository-relative.

| Question | Source |
|---|---|
| What are we promising? | [Product brief](product-brief.md) and [design](design.md) |
| What is ready? | [Progress](progress.md) and the phase entries, or the record once joined |
| How does it work? | [Contracts](technical.md), [code map](code-map.md) and [ledger](ledger/INDEX.md) |
| What must pass? | [Workflow inventory](workflow-parity.md) and [PR checks](pr-opening.md) |

## Starting evidence

Phases 1 and 2 shipped in PR #33. The [installed two-session pilot](research/phase-2/2026-11-09-final-combined-acceptance.md) passed on Codex 0.167.0 in an exclusive separate clone. It used parallel recon, explicit validation, a local commit and confirmed fresh pickup. On 2026-12-11 plugin 2.70.4 refused CLI and app-server 0.177.1. The changed group F candidate passed both installed sessions on 0.177.1. Verify the actual installed version in each new session.

PR #63 shipped groups F and H. Version 2.72.0 added groups G and K. PR #65 shipped groups L and M in 2.73.0. Version 2.74.0 covers only the protective part of group N. Start new workers from an integration branch that includes the current release. Verify ancestry before starting another worker. The old PR A assignment ended. PR B has reusable, unmerged work at `ed3cf55`. See [the recovery map](code-map.md#work-to-reuse-from-the-old-pr-b). Do not launch against stale phase groups or overwrite that worktree.

Phase 5 stays withdrawn. Native hosts own updates. No changes to personal installations, approvals or publication authority follow from this plan. Keep earlier reviews, research and PR A evidence as historical records.
