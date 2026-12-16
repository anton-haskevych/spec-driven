# PR opening and release gates

## Spec state

PR #89 · feat/codex-runtime-support-pr-u
PR #89 merged 2026-12-15 as c727f34 (squash).

[2.93.3](https://github.com/anton-haskevych/spec-driven/pull/89) merged the [Phase 6 fixes](research/phase-6/2026-12-15-ordinary-start-results.md). The candidate ran two dependent Codex workers through handoff and a final review hold. See the [main CI run](https://github.com/anton-haskevych/spec-driven/actions/runs/49732906747) for the current verdict. Group U has merged. Preserve its PR history when placing follow-up work.

On December 15, the installed Codex 2.93.3 package and a clean archive of `c727f347` both reported `sha256:e30197d29db9be648f6e9e6f77afca17d095587b4bc3d873e2ce372ef236f99a`. The installed update entry read the live board and selected 6a for pickup. The installed Desktop and CLI crew runs and clean reinstall remain open.

PR #88 · feat/codex-runtime-support-pr-y
PR #88 merged 2026-12-15 as e234e77 (squash).

[2.93.2](https://github.com/anton-haskevych/spec-driven/pull/88) delivered the [Codex review and continuation fixes](research/phase-6b/2026-12-15-ordinary-work-results.md). [Main CI](https://github.com/anton-haskevych/spec-driven/actions/runs/49725010121) and live transfer between hosts are separate checks.

[PR #82](https://github.com/anton-haskevych/spec-driven/pull/82) delivered 2.90.0. [PR #83](https://github.com/anton-haskevych/spec-driven/pull/83) delivered 2.91.0 and passed [main CI](https://github.com/anton-haskevych/spec-driven/actions/runs/49454419006). [2.92.0](research/phase-6/2026-12-14-release-2.92.0.md) shipped directly on main.

| Group | Delivered | Remaining evidence |
|---|---|---|
| X · 6a | Planning in the project checkout, creation and fresh pickup | 6a.4 covers user steps, ownership refusal, recovery and release evidence. |
| Y · 6b | Codex review, execution, handoff and fresh pickup in #88 | Live transfer between hosts stays in compatibility verification. |
| U · 6 | Selection, crew startup, handoff and refill in #89. Task 6.5 covers package and adapter checks. | Installed Desktop and CLI runs, wider crew recovery, hosted delivery, upgrade and compatibility evidence. |

### Earlier groups

PR #33 delivered phases 1 and 2. Keep B–E retired. Preserve old B work at `ed3cf55`.

| Delivery | Group → phase |
|---|---|
| Existing specs | F → 2a, H → 4, K → 4c, L → 4d |
| Parallel observation, shared state and handoff | G → 2b, M → 2c, N → 2d, O → 2e, 2g–2i, 2p, 2u–2w. P → 2f, 2j–2o, 2q–2t |
| Planning and review | I → 4a, 4e–4g, 3n, 4j, 4l. J → 4b, 4h, 4i, 3o, 4k |
| Automation | Q → 3. R → 3a, 3p. S → 3b, 3d–3f. V → 3ga. W → 3gb. T → 3c, 3g, 3h, 3i, 3j, 3k, 3l, 3gc, 3m |

Use the [pickup guide](CLAUDE.md#start-here) for priority and the live board for dependencies. Check the published default branch and board before placement. Keep current project settings for ready PRs and squash merges. Historical PR A permissions do not authorize further publication or personal rollout.

## Public delivery

The deliverable is a publicly installable version of the existing plugin. Assess the smallest complete user workflow at every integration. Do not wait for unrelated groups. Track the release obligation until the published version works from a clean installation.

| Stage | Required result |
|---|---|
| Integrated | Trace the ordinary request through the actual skill, capability checks, dispatcher and adapter. Identify injected-only paths. Keep inaccessible behavior private and name the missing connection. |
| Adopted in development | Record actual use of the supported entry and revision. Compare read-only results first. Exercise writes only in an authorized disposable project. An independent controller, fixture or raw internal call cannot establish native adoption. |
| Codex installed | Prove the advertised scope through the normal command on a frozen package, with real session identity and the expected effects. Include refusal and recovery. Keep commands outside the tested scope closed. |
| Compatibility | Run shared policy and adapter contract checks at the changed boundaries. Record outstanding live Claude checks separately. Require real paired evidence for mixed behavior. Never turn an unavailable source into an empty roster. |
| Public | Select the reviewed dependencies on clean current main. Verify capabilities, aliases, docs, both manifests and marketplace version. Apply the common and group gates, release authority, review holds and exact-head CI. After publication, verify main CI, installed revision and the same user request on a clean install. |

A Codex-only result is independently reportable. It does not close a mixed-host requirement. An independently releasable improvement can ship when its own applicable gates pass. The first one-spec crew cycle is a milestone within group T. Keep the full T requirements below. If a narrower public scope needs a change to those requirements, record that decision explicitly before release.

At handoff retain one entry per outcome with request, owner, revision, installed and adoption results, remaining checks, and the next action. Once public, add version, PR, merge SHA and clean-install result. Keep private operational records out of release artifacts. No push, merge, personal rollout or production operation is authorized by this plan.

## Codex overseer milestone

**Passed for one private installed Codex spec on December 13, 2026.** The [installed result](research/phase-6/2026-12-13-installed-one-spec.md) verifies one request, two reviewed and tested changes, both local lane handoffs, client reconnection, two automatic closes, one refill and cleanup. The [earlier command test](research/phase-3h/2026-12-12-refill-results.md) used recorded native boundaries. Daemon restart, broader crew scenarios and public delivery remain unverified.

The [December 15 exercise](research/phase-6/2026-12-15-ordinary-start-results.md) verified ordinary crew startup through the final PR decision on a disposable file plan. This port now tracks its own work on the shared board. Keep acceptance runs and their writes in disposable projects. The following checks apply to the relevant release groups.

1. Before native calls, establish [participation and capacity](technical.md#source-participation-before-native-calls). Verify zero Claude CLI, SDK, child process or fallback invocations, including discovery, retries and cleanup. If a required check cannot run, preserve the hold.
2. Give the ordinary Codex overseer one request to run the named spec. Without further routine replies to controller or workers, register one controller and select a ready execution phase. Reserve one target and slot atomically before placement. Verify the actual worker's source, thread, turn, checkout and loaded revision. Require an actual execution brief and the worker's own recon, source-grounded preflight, independent code council, tested change and handoff in one session. A receipt-only launch intentionally performs none of these steps.

   Verify two equivalent launches reuse the same delegation capability without a per-worker seat check. Change relevant configuration and verify revalidation. Exercise a real delegate failure before coding and a lost reply without duplicate launch. With five execution slots occupied and reviewers running, allow one additional eligible execute worker. Race the final slot and refuse a seventh. Use controlled fixtures for count and race cases. Keep real execution and handoff proof separate.
3. Disconnect and resume the controller. A lost acknowledgement or competing tick must leave exactly one launch. Reconnect to the owned turn. Verify that a replaced prompt receives no stale reply. When the exact native request is unavailable, show the hold, offer the verified original session where supported and keep independent work moving. Hold uncertain starts, later user activity and surviving children.
4. Exercise wait, check and tick. Observe the real worker recording progress, saving the note, committing and completing the authorized handoff. Require its structured handoff, verified published commit and merge-back where required, clean tree, resolved queue and released claim. Confirm owned children have ended and archival is acknowledged before freeing the slot. Observe exactly one refill for a second eligible phase. Close it and verify no owned job or test claim remains.
5. Require exactly two worker closes, one refill and zero additional scheduling, update, publication or release replies. Record genuine human decisions separately. Record revision, launch count, occupied slots, Git and board evidence and recovery outcome. Separately prove concurrent workers, duplicate controllers, board-wide mode and both PR modes. Require interactive PR evidence before unattended handling. Complete review and spin-off acceptance with 3o and 3n respectively.

During the Claude pause, run only checks audited for indirect host calls. Use recording test doubles that fail on attempted Claude invocation. Exercise both proven absence and unavailable participation. Fixtures can verify refusal and recovery logic. Only a real installed run earns the milestone.

## Installed acceptance by group

Each row is a release obligation for the combined work. Record results as the relevant capability lands, including exact revision, tested scope, failure and cleanup evidence. A local phase handoff cannot satisfy a release row. Missing evidence keeps the affected operation gated. No standalone testing phase or repeated full run per worker.

| Group | Required installed evidence before acceptance |
|---|---|
| X | Run 6a against two independent origins with matching spec names, including an already active project. Confirm the approved revisions, card attribution, one board plan per origin and recovery after a lost response. Reuse relevant I and O checks. |
| Y | Run 6b from that exact plan. Verify independent review, an edit by another session and fresh handoff pickup in both directions. Reuse J, O, P and R checks. |
| O | File and joined plans, join and import, progress, edits, questions, parking, field conflicts, offline replay, PR sync, page, record, export and unjoin. Verify both editors, attribution and stale refusal. |
| P | Normal status, inferred and named targets, owner filtering, confirmed resume, direct execute, update and handoff with guarded hooks. Exercise Claude → Codex → Claude and the reverse, both docs policies, file and joined plans, simultaneous different phases, rejected and uncertain sends, retry, merge-back and clean release. |
| Q, R | Real terminal placement, loaded revision and exact request, ordinary routing, multiple numbered choices, inheritance and overrides both ways, unavailable terminal, busy refusal and lost replies. |
| S | [Six-worker accounting](ledger/decision-execution-capacity.md), reusable configuration evidence, real owned turn and actual delegation, disconnect, restart, approval, input, failed control, foreground and yielded children, later user continuation and verified archive. |
| V | Both supported launchers share the machine lock and capacity evidence. Test legacy migration, a missing repository, a restart and a race for the sixth worker. Never charge reviewers or tools against the cap. |
| W | Through the actual worker question and attention paths demonstrate immediate decisions, one timed delegated decision, a timely human override, revocation and a genuine human-only hold. Exercise restart, competing ticks and a changed native prompt. Verify independent work finishes before the answer and the blocked piece resumes once. |
| T | The [Codex milestone](#codex-overseer-milestone), with V and W together, then both hosts, one-spec and board-wide crews, lane and owner rules, caps, pause, rotation, parking, competing controllers, concurrent workers and no orphaned work. Exercise interactive and unattended PR review, hold, auto, changes, deployment waits and authorized close. |
| I, J | Spin-off seed, research, promotion, same-session prep and creation, fresh independent council and all five specialists. Exercise all seven roles, project override and missing results. On one installed release complete the isolated idea-to-review-to-execute cycle with tests, progress, handoff and confirmed pickup. Verify shared plan and review publication both ways and interrupted recovery. |
| U | All inventory rows, drift checks, upgrades, reinstall, hook trust changes, fresh recovery, rollback limits and both hosts’ regression evidence. |

For group U, include the [Desktop and CLI startup case](phases/phase-6-compatibility-gates.md#start-an-existing-spec-from-desktop-or-cli) in the named run. Start with files, prior branches and a real controller. Retain the existing joined-plan regression. Verify that uncertain ownership leaves the original work intact.

### Installed confirmation checks

Apply the [CP1 comparison](workflow-parity.md#confirmation-parity) to the affected group on the actual frozen installation. Keep the existing scenarios above. Prove effects, refusals and recovery through ordinary entries. A recorded socket, private binding or separate development controller cannot pass these checks.

- **T · 3gc and 3m.** Repeat the one-request cycle with another eligible lane, competing controller, human park, pause, lost reply and review hold as separate cases. Verify named versus board scope, real lane landing, separate babysitter capacity and no unauthorized merge. Prove unattended close only under its own ship policy.
- **P · 2q–2t.** Compare direct execute with interactive resume and alternative chunk choice. Exercise explicit and same-turn progress, file and joined handoff, lane gates and leased retry. Verify local-only limits and unknown-send recovery without another approval.
- **O · 2u–2w.** Ask, park and accept the scoped answer once. Verify explicit joins, plan, card and field changes and authorized record and PR sync. Keep status passive and destructive or conflicting choices protected.
- **R · 3p.** Deliver two valid rows from one selection, defer a shared tree and recover partial delivery. Reject stale menus and busy or changed targets. No prior publication reply is required.
- **I and J · 4j–4l.** Capture clear ideas and start explicitly requested prep. Retain brief, design and review forks. Verify one authorized creation and fresh review, agreed corrections and scoped delivery without codes or repeated invitations.
- **U · 6.** Require each affected caller and both hosts' evidence. Keep outstanding public delivery visible through clean-install verification.

## Pre-PR checks

Apply common checks and only the scenarios for the group being shipped. Record results against the candidate for that PR. Earlier checks cannot certify a different build. Batch compatible changes. Run focused checks per change, then exercise the combined interfaces. Keep the repository's per-commit gates and one full local suite per frozen candidate. A prohibited check stays pending and blocks the corresponding gate. Keep independent development moving during CI.

### 2.92.0 · [Desktop discovery](research/phase-6/2026-12-14-release-2.92.0.md)

- [x] Verify the three published declarations, matching candidate and marketplace assets, type check and fast tests.
- [x] Open the Phase 6 pack in the related exclusive clone and verify the named overseer lookup from Desktop.
- [ ] Confirm full-suite results and [release CI](https://github.com/anton-haskevych/spec-driven/actions/runs/49483217577). The full local run stopped early.
- [ ] Verify the active Codex install, trusted hooks and ordinary Desktop and CLI runs. The local updater requires a merged PR and this release has none.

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
| V | Shared machine admission and recovery across participating repositories |
| W | Delegated choices, human-only holds, clean isolation and resumption without duplicate effects |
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
