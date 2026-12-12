# PR opening and release gates

## Spec state

PR #33 · feat/codex-runtime-support-pr-a
PR #33 merged 2026-11-09 as f55dfbd (squash).

Group A covered 1 and 2. See [installed acceptance](research/phase-2/2026-11-09-final-combined-acceptance.md). Retire the previous B–E grouping. Preserve the unmerged B work at ed3cf55 for selective reuse. Each new group ships independently when its dependencies land.

| Delivery | Group → phase |
|---|---|
| Existing specs | F → 2a, H → 4, K → 4c, L → 4d |
| Parallel observation, shared state and handoff | G → 2b, M → 2c, N → 2d, O → 2e, P → 2f |
| Planning and review | I → 4a, J → 4b |
| Automation | Q → 3, R → 3a, S → 3b, T → 3c |
| Continuing parity | U → 6 |

Use [progress](progress.md) for priority and phase dependencies for eligibility. Check the published default branch and board before placement. Keep current project settings for ready PRs and squash merges. Historical PR A permissions do not authorize further publication or personal rollout.

## Pre-PR checks

Apply common checks and only the scenarios for the group being shipped. Record results against the candidate for that PR. Earlier checks cannot certify a different build.

### Groups F and H · [2.71.0 release checks](research/phase-4/2026-12-11-release-2.71.0.md)

- [x] gate: pre-pr
- [x] Validate the spec, graph, phase references, inventory, version agreement and frozen install. Verify the installed package contains every required asset and has no dependency on personal cache edits.
- [x] Run focused tests and Claude regressions for every changed boundary, including ordinary chats, existing approvals and unsupported actions refusing before side effects.
- [x] Run the group's installed scenario under the supported configuration. Retain revision, versions, outcome, limitations and cleanup. Use disposable projects and controlled remotes for mutation tests. Leave unavailable checks pending.

### Groups G and K · [2.72.0 release checks](research/phase-2b/2026-12-11-release-2.72.0.md)

- [x] gate: pre-pr
- [x] Verify version agreement, frozen install, package inventory, specification and graph.
- [x] Run focused and full checks, including existing Claude behavior and refusal paths.
- [x] Compare installed board views, offline reads and changed PRs. Verify scoped hooks, review and fallback on disposable projects.

### Groups L and M · [2.73.0 release checks](research/phase-4d/2026-12-11-release-2.73.0.md)

- [x] gate: pre-pr
- [x] Check versions, frozen install, packaged bytes, spec doctor and graph.
- [x] Run focused, fast and full suites including legacy behavior and refusal paths.
- [x] Exercise installed fresh pickup, separate confirmation, remote namesakes and missing sources in disposable projects.

### Group N · [2.74.0 protective checks](research/phase-2d/2026-12-11-release-2.74.0.md)

- [x] gate: pre-pr
- [x] Verify version agreement, frozen install, packaged files, doctor and graph.
- [x] Run focused, fast and full suites for claim preservation, handoff, placement, prune, crew and PR checks.
- [x] Check installed observation, isolated pilot and legacy refusal against a future writer floor. Compare explicit selection with ordinary native resume.

This gate covers protection only. Native resume selected an older package. Keep phase 2d open and require the full group N scenario below before mixed activation.

### 2.75.0 · [Replay protection and workflow checks](research/phase-6/2026-12-11-release-2.75.0.md)

- [x] gate: pre-pr
- [x] Check the spec, graph, published versions, frozen install and package inventory.
- [x] Run focused, fast and full suites with legacy replay, changed session ownership and pickup refusal cases.
- [x] Compare the two isolated installations and confirm that the packaged Codex entry refuses planning and review.

This covers the protective changes and deterministic tests. The installed feature scenarios for groups I, J, N, O, Q and U remain open.

### 2.76.0 · [Cleanup and record protections](research/phase-6/2026-12-11-release-2.76.0.md)

- [x] gate: pre-pr
- [x] Verify versions, frozen dependencies, package contents, doctor and graph.
- [x] Run the regression suites for stale cleanup, record conflicts, planning and review boundaries.
- [x] Verify installed replay, maintenance refusal and disabled Codex entry paths.

This covers only the protective changes. The full scenarios for groups N, O, I and J remain open.

### 2.77.0 · [Process checks during cleanup](research/phase-2d/2026-12-11-release-2.77.0.md)

- [x] gate: pre-pr
- [x] Check version agreement, frozen dependencies, specification, graph and packaged files.
- [x] Verify parked processes, same-ID sessions, failed inspection, the idle control and existing Claude behavior.
- [x] Exercise both installed copies, Claude maintenance refusal and the disabled Codex modes.

This protective release leaves the full group N scenario open.

### 2.78.0 · [Detached cleanup and ownership checks](research/phase-2d/2026-12-11-release-2.78.0.md)

- [x] gate: pre-pr
- [x] Check versions, frozen dependencies, spec, graph and packaged files.
- [x] Verify detached job ownership, legacy claims, competing takes, stale owners, changed refs and hidden work.
- [x] Exercise installed cleanup, writer refusal and the isolated module checks on both packages.

This release covers protective changes and disconnected tests. Group N still requires installed host competition and native enforcement before activation.

### 2.79.0 · [Cleanup, page and handoff checks](research/phase-6/2026-12-11-release-2.79.0.md)

- [x] gate: pre-pr
- [x] Verify frozen install, versions, assets, graph and spec.
- [x] Test cleanup, stale answers, interrupted publication, queued work and declared review evidence.
- [x] Compare both installed packages and exercise the Claude close check and disabled Codex entry.

All outstanding group scenarios remain open.

### Later groups

Repeat all four checks above for each new candidate.

Select the matching row for the installed check above.

| Group | Scenario |
|---|---|
| F | Current-host isolated execute, update, handoff and confirmed fresh resume |
| G | File and joined plans, filters and a changed PR without shared writes |
| H | On both installed hosts compare main entry and aliases with real arguments, phase hints and project overrides. Check separate resume confirmation, status, local update and handoff. Exercise missing assets and ambiguous requests. Verify no raw fallback or assumed Claude identity. Trace an ordinary chat for zero spec context and no discovery. |
| I | Capture an idea and keep prep and create together. Verify isolation and separately exercise authorized file and board publication |
| J | Independent review with council, all five lenses and project overrides. Complete the isolated idea-to-resume cycle on one release and test authorized cross-host review publication separately |
| K | Trusted pre/post feedback, invalid edit correction and trust recovery after upgrade |
| L | Execute an existing spec, update and hand off locally. Verify lessons and the installed revision in a fresh session, Stage A halt and separately confirmed pickup |
| M | Equal IDs across sources and partial outages |
| N | [Compatible installed pair and one-time restart](ledger/decision-compatible-writers.md), two competing takes, displaced release, late resume during prune, incompatible-client refusal by current tools and safe rollback |
| O | Writes from both hosts, offline recovery and conflict handling |
| P | Existing file and joined specs handed off both ways, including a failed send |
| Q | Real terminal, placement, loaded assets and native settings |
| R | Routing, numeric replies, spin-offs and interactive hold |
| S | Disconnect, restart, attention, failed control and child cleanup |
| T | Controlled crew, hold and auto scenarios with cleanup |
| U | Complete [inventory](workflow-parity.md), drift detection and documented upgrade and recovery paths |

### 2.81.0 · [Current writer protections](research/phase-2d/2026-12-11-writer-checks.md)

- [x] Check matching isolated installations and native ownership competition, takeover, displaced release and rollback.
- [x] Verify pending close refusal, a clean control and disabled public planning and review.

Require the pre-pr gate on the frozen release commit before publication. This scope leaves activation and the remaining group N worktree checks open.

### 2.83.0 · [Ownership and workspace checks](research/phase-2d/2026-12-11-release-2.83.0.md)

- [x] Verify both installed readers, matching package bytes, restart confirmation and mismatched revision refusal.
- [x] Exercise concurrent take, displaced release, fresh placement and reuse, late resume during removal and rollback.

Require the pre-pr gate on the frozen commit. Keep public mixed operation disabled.

### 2.84.0 · [Published status on both hosts](research/phase-2f/2026-12-11-published-status.md)

- [x] Compare the installed status alias and Claude context command on file and joined plans with unsent local edits.
- [x] Verify that local branch tips, edits, remote refs and pending board changes stay intact.
- [x] Check stale feature tips, Git replacements, export attributes and redirected fetch destinations in disposable repositories.

Apply the common checks to the frozen release. This read leaves the full group P handoff scenario open.

### 2.85.0 · [Host comparison and protected pickup](research/phase-2d/2026-12-12-release-2.85.0.md)

- [x] Check both installer inventories, version declarations, frozen dependencies, doctor, graph, typecheck, fast and full tests.
- [x] Verify a committed handoff, refusal of ignored or linked guidance, read-only status and ordinary Claude after rollback.
- [x] Exercise the replacement pair, competing claims, displaced release, late resume and cleanup on the frozen candidate.

The public release leaves shared writes disabled. [Later private trials](research/phase-2f/2026-12-12-joined-pickup.md) have separate revisions.

### 2.86.0 · [Recovery after a paired upgrade](research/phase-2d/2026-12-12-release-2.86.0.md)

- [x] Verify a replacement installation on both hosts, explicit rebind, refusal of incompatible pickup and safe rollback after drain.
- [x] Race installed claims, preserve a displaced release and check placement, guarded reuse and cleanup during late resume.
- [x] Compare the archive, versions and frozen tree. Run focused, fast, full and CI checks.

Group N passed. Public shared Codex editing remains disabled pending groups O and P.
