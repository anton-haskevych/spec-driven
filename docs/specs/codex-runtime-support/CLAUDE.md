---
created: 2026-11-08T19:10:00-08:00
updated: 2026-12-13T19:47:00-08:00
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

**Read [assignment priority](progress.md#assignment-priority) first.** The overseer must use this order on every launch, restart and refill. Workers verify new assignments against that checklist. Existing assignments retain their original brief ranks as recorded there. The graph determines prerequisites. Phase numbers, ready-list display order and old worker assignments do not determine priority.

**[CP1 · Confirmation parity](ledger/decision-confirmation-parity.md).** One request to run a spec covers routine scheduling, worker handoff and refill within existing authority. 3gc precedes 3m in T. Other eligible lanes may proceed independently. Apply CP1 wherever an earlier private result describes an extra reply. For new assignments prioritize work on existing specs. See the checklist for current completion marks. Prior results, including 3l, remain historical evidence.

**58 of 59 phases complete. Phase 6 remains open.** The [installed Codex milestone](research/phase-6/2026-12-13-installed-one-spec.md) passed in a provisioned disposable project. One request produced two tested worker handoffs, two automatic closes and one refill. A client rejoined the same running turn. The normal 2.89.0 installation was restored. This port stays file-backed.

**Delivery target.** Choose the earliest useful workflow that can meet the [public delivery rules](pr-opening.md#public-delivery), then iterate through Codex. Preserve the [adoption decision](ledger/decision-public-adoption.md), every group gate and the existing Claude workflow. No public action or live Claude check is authorized.

**Assign the complete phase.** The [canonical crew brief](../../../skills/spec/crew-brief.md#launch-brief) points to [execution](../../../skills/spec/execute.md#crew-worker) and [handoff](../../../skills/spec/handoff.md#4-signal-completion). The phase owner follows that workflow through the actual caller, registered tests, conflict resolution and permitted merge-back. The [port-specific constraints](design.md#one-session-worker-contract) explain private checkouts and capability limits. The overseer schedules, verifies and refills.

**Execution capacity.** Count up to six execution workers machine-wide. Reviewers and tools consume no worker slots. Reuse delegation support for an unchanged launch configuration and require actual recon and council during execution. Apply the [capacity decision](ledger/decision-execution-capacity.md) to 3g before interpreting older qualification holds.

**Parallel crew work.** [3ga](phases/phase-3ga-shared-worker-capacity.md) handles machine capacity and [3gb](phases/phase-3gb-autonomous-decision-making-and-blocker-isolation.md) handles decisions. Both are complete in the private plan. A three-minute intervention window applies only to an already delegated choice. Continue other work immediately. [Park only the affected work](ledger/decision-blocker-isolation.md). Never infer human approval from silence.

Read the [implementation order](design.md#parallel-implementation), [source starting points](code-map.md#phase-starting-points) and [installed checks](pr-opening.md#codex-overseer-milestone). The [council decision](ledger/decision-overseer-first.md) preserves the full workflow.

[2.89.0](https://github.com/anton-haskevych/spec-driven/pull/81) shipped the local board summary. Its squash is already in the private integration history. Never repeat publication or the earlier merge rehearsal. See the [INT6 assessment](research/phase-3c/2026-12-12-public-delivery-review.md) for the historical baseline. Use the [phase 6 handoff](in-flight/phase-6.md) for current gaps.

[2.88.0](https://github.com/anton-haskevych/spec-driven/pull/80) added local `record status` in Codex. The command reads the last fetched board, local cache and queued work. It does not publish. [Two simultaneous installed clients](research/phase-2e/2026-12-12-concurrent-hosts.md) worked on different phases in a separate private trial.

[2.87.0](https://github.com/anton-haskevych/spec-driven/pull/79) shows the last verified task editor on a named live plan. Both installed hosts distinguished that editor from an active session. Cached and disconnected reads omitted attribution. The private [handoff and offline checks](research/phase-6/2026-12-12-installed-workflows.md) use separate builds.

[2.86.0](research/phase-2d/2026-12-12-release-2.86.0.md) recovers an existing paired checkout after both plugins change. Older sessions must drain before the one-time restart. Use the [compatible writer decision](ledger/decision-compatible-writers.md). Both hosts can [read published status](research/phase-2f/2026-12-11-published-status.md).

The December 12 handoff counted nine completed phases out of eighteen. The current checklist supersedes that count. See [current progress](progress.md). Phase 2d covers ownership and worktrees. Shared Codex writes stay disabled pending the board and handoff gates. The [2e](in-flight/phase-2e.md) and [2f](in-flight/phase-2f.md) notes preserve earlier evidence. The [installed plan trial](research/phase-2e/2026-12-12-two-host-edits.md), [file handoff](research/phase-2f/2026-12-12-file-pickup.md) and [joined round trip](research/phase-6/2026-12-12-installed-workflows.md) used isolated projects and private builds.

## Earlier release checks

[2.85.0](research/phase-2d/2026-12-12-release-2.85.0.md) compared both installations. [2.81.0](research/phase-2d/2026-12-11-writer-checks.md) exercised ownership, [2.79.0](research/phase-6/2026-12-11-release-2.79.0.md) covered cleanup and page changes, and [2.78.0](research/phase-2d/2026-12-11-release-2.78.0.md) reserved detached cleanup before launch.

[2.77.0](research/phase-2d/2026-12-11-release-2.77.0.md) protects parked processes during cleanup. The [cutover review](research/phase-2d/2026-12-11-cutover-review.md) documents historical hazards.

See the [2.76.0 checks](research/phase-6/2026-12-11-release-2.76.0.md) and [ownership history](research/phase-2d/2026-12-12-ownership-history.md). The earlier controller handoff predates the current assignments and releases. Ordinary Claude Code resume loaded 2.72.0 during the [2.74.0 trial](research/phase-2d/2026-12-11-release-2.74.0.md). Group N passed for the tested pair on 2.86.0.

Version 2.76.0 rechecks worktrees during cleanup and preserves unknown or conflicting record edits. A compatible CLI alone does not protect against [older detached processes](research/phase-2d/2026-12-11-native-reentry.md). The work recorded in [2e](in-flight/phase-2e.md), [3](in-flight/phase-3.md), [4a](in-flight/phase-4a.md), [4b](in-flight/phase-4b.md) and [6](in-flight/phase-6.md) was the state at that release. Only phase 6 remains open. The public Codex entry still refuses planning and review.

The later [private installed cycle](research/phase-4b/2026-12-11-installed-local-cycle.md) reached confirmed local pickup from a new idea. Public planning, review and shared Codex writes remain disabled. Check the [loaded hook paths](in-flight/phase-6.md) in a fresh session.

The [2.73.0 release checks](research/phase-4d/2026-12-11-release-2.73.0.md) cover independent local pickup and session identity. Recheck [progress](progress.md) before assigning work.

Phases 2b and 4c passed [2.72.0 release checks](research/phase-2b/2026-12-11-release-2.72.0.md). The [earlier adoption decision](ledger/decision-deliver-value-incrementally.md) records the original sequence.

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
