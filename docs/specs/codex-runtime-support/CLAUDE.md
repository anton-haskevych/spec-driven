---
created: 2026-11-08T19:10:00-08:00
updated: 2026-12-11T13:09:49-08:00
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

**Improve the next session on an existing spec first.** Follow [progress.md](progress.md) in order among ready phases. Phase 4 passed installed acceptance locally. Implement 4c next, then 4d. Run 2b in parallel when possible. Continue through 2c–2e and meet at 2f for shared handoff. Planning and full review follow in 4a and 4b. See the [dependency graph](design.md) and [decision](ledger/decision-deliver-value-incrementally.md).

For each new session on this spec, use the latest verified build available for the requested work within the launch authorization. Match its actual root and revision to the handoff before starting. [Phase 2a](research/phase-2a/2026-12-11-installed-local-cycle.md) passed installed checks locally. [Phase 4 on both hosts](research/phase-4/2026-12-11-installed-acceptance.md) verified group H assets at `sha256:77ea5daf47c4bf7aea590986f531f4c5c317964fe913bd03f1db762d9629ebd0`. The temporary installs were removed. Use that verified revision for the next authorized source session. The default installation remains unchanged.

Read the authored parent guide at `~/IdeaProjects/claude-plugins/CLAUDE.md`. In phase files, bare mode filenames and `tools/` are relative to `skills/spec/`. Paths starting with `skills/`, `agents/`, `hooks/`, a dot directory or `scripts/` are repository-relative.

| Question | Source |
|---|---|
| What are we promising? | [Product brief](product-brief.md) and [design](design.md) |
| What is ready? | [Progress](progress.md) and the phase entries, or the record once joined |
| How does it work? | [Contracts](technical.md), [code map](code-map.md) and [ledger](ledger/INDEX.md) |
| What must pass? | [Workflow inventory](workflow-parity.md) and [PR checks](pr-opening.md) |

## Starting evidence

Phases 1 and 2 shipped in PR #33. The [installed two-session pilot](research/phase-2/2026-11-09-final-combined-acceptance.md) passed on Codex 0.167.0 in an exclusive separate clone. It used parallel recon, explicit validation, a local commit and confirmed fresh pickup. On 2026-12-11 plugin 2.70.4 refused CLI and app-server 0.177.1. The changed group F candidate passed both installed sessions on 0.177.1. The default installation is unchanged.

Start new implementation from current main after the revised plan reaches the authoritative source. The old PR A assignment ended. PR B has reusable, unmerged work at `ed3cf55`. See [the recovery map](code-map.md#work-to-reuse-from-the-old-pr-b). Do not launch against stale phase groups or overwrite that worktree.

Phase 5 stays withdrawn. Native hosts own updates. No changes to personal installations, approvals or publication authority follow from this plan. Keep earlier reviews, research and PR A evidence as historical records.
