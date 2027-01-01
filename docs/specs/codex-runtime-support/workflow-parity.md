# Required workflow parity

Refactor baseline: published 2.90.0 (`b92f5c1f`). Preserve the original Claude workflow at 2.70.4 and later improvements. A listed alias, a private implementation or a passing refusal test cannot establish that a user can perform the task.

[6a](phases/phase-6a-plan-in-the-project.md) owns ordinary planning. [6b](phases/phase-6b-review-and-continue.md) owns review through handoff. [6](phases/phase-6-compatibility-gates.md) owns automation and final compatibility. Each owner removes redundant tests in the same change and retains evidence for each distinct failure. Mark verified behavior only for the revision, host and scope actually exercised.

The [November installed pilot](research/phase-2/2026-11-09-final-combined-acceptance.md) proved isolated execution, parallel recon, explicit recall and correction, local handoff and confirmed fresh resume on 0.167.0. It closed 2. Phase 2a repeated the isolated cycle on 0.177.1 with a temporary candidate. See the [installed acceptance](research/phase-2a/2026-12-11-installed-local-cycle.md) for the exact revision and remaining limits.

PR #63 shipped the [2.71.0 release](research/phase-4/2026-12-11-release-2.71.0.md). See [installed observation and feedback](research/phase-2b/2026-12-11-installed-observation-and-feedback.md) for local 2b and 4c evidence, including the optional version 3 board footer warnings.

The [2.73.0 checks](research/phase-4d/2026-12-11-release-2.73.0.md) cover installed local pickup and source identity. [2.76.0](research/phase-6/2026-12-11-release-2.76.0.md) protects existing cleanup and queued writes. The later [private cycle](research/phase-4b/2026-12-11-installed-local-cycle.md) covers isolated planning and review on a separate build. Use the [compatible writer and restart policy](ledger/decision-compatible-writers.md) for current group N acceptance.

[2.78.0](research/phase-2d/2026-12-11-release-2.78.0.md) tested cooperative ownership with supplied session evidence. [2.79.0](research/phase-6/2026-12-11-release-2.79.0.md) tested cleanup, board answers and close checks. These results leave installed mixed ownership, shared publication and end-to-end review pending.

[2.86.0](research/phase-2d/2026-12-12-release-2.86.0.md) passed the installed ownership and restart checks. Later [private installed trials](research/phase-6/2026-12-12-installed-workflows.md) cover the local planning cycle, joined progress and Codex worktree placement. A [shared plan trial](research/phase-2e/2026-12-12-two-host-edits.md) confirmed attribution in both directions after changing a task. The public shared editing gate remains closed.

## Installed evidence and remaining coverage

[PR #89](https://github.com/anton-haskevych/spec-driven/pull/89) merged 2.93.3 at `c727f347`. The [Phase 6 candidate](research/phase-6/2026-12-15-ordinary-start-results.md) demonstrated phase-only execution, fresh pickup, two real Codex workers, one refill and a final review hold. Task 6.5 passed the inventory, packaging and adapter checks. The [installed 2.93.3 package](pr-opening.md#spec-state) matched the merged revision and read the live board. See [main CI](https://github.com/anton-haskevych/spec-driven/actions/runs/49732906747) for the release checks.

[Phase 6b](research/phase-6b/2026-12-15-ordinary-work-results.md) is complete for Codex. [PR #88](https://github.com/anton-haskevych/spec-driven/pull/88) delivered 2.93.2. [Phase 6a](research/phase-6a/2026-12-15-6a.4-results.md) compared both planning baselines, verified refusal and recovery, and found a validation error in 2.93.3. The 2.93.4 candidate passed the interrupted guide check. Live transfer between hosts remains deferred.

The [private installed Codex run](research/phase-6/2026-12-13-installed-one-spec.md) passed the named one-spec milestone on the canonical skill. It covered two tested changes, recorded progress, verified handoffs, a client reconnect, two automatic closes and one refill. The public installation was restored. Pending labels below track the remaining [group checks](pr-opening.md#installed-acceptance-by-group), including both hosts, aliases and [public delivery](pr-opening.md#public-delivery).

The [2.92.0 marketplace checks](research/phase-6/2026-12-14-release-2.92.0.md) passed the Desktop lookup that [failed in 2.91.0](in-flight/phase-6.md#december-14-desktop-crew-failure). The installed [file-backed spec scenario](phases/phase-6-compatibility-gates.md#start-an-existing-spec-from-desktop-or-cli) remains open on both Desktop and CLI.

## Confirmation parity

For every [CP1](ledger/decision-confirmation-parity.md) phase compare the same user task at `22e7ec7b` and `6e621674` with the post-3l private path at `e23bce1e`. Keep the later one-spec and lane behavior. Trace both adapters from the actual entry. A prompt found only in a helper is a lead until reproduced. Use the highest permitted caller and identify any gap to the ordinary installed route.

1. Register a regression that fails on the extra interaction or missing effect. Record the initial request, any actual choices, observed turns, actor, scope and exact resulting work. Double only external boundaries in disposable fixtures. Never prewrite the result, inject an approval, simulate a human gate or substitute a preview for delivery.
2. Assert the expected interaction count together with the effect. Exercise explicit restrictions, a real decision left pending, refusal, changed inputs, interrupted delivery and recovery without duplicate work. Confirm that observation remains passive. For genuine decisions test accepted natural input separately from automatic cases.
3. At handoff list each prompt removed, each remaining decision and why, caller, revision, registration, effects and missing coverage. Record private proof, actual adoption, [installed checks](pr-opening.md#installed-acceptance-by-group), cross-host regression and public delivery separately. Phase 6 stays open for any unnecessary interruption or missing acceptance.

## Private caller evidence

These are selected **private** passes from the twelve owner trees. The links identify their evidence and tested commits. Suite and scenario names are relative to `skills/spec/tools/tests/` with `.git.test.ts` and `.ts` omitted. Inputs count person turns for the stated path, including the request. Routine counts additional confirmations. Exclude separate refusal probes, technical retries, repeated reads and worker dispatches. An unknown outcome stays held until reconciled.

| Phase | Suite | Scenario | Inputs | Routine | Request and genuine decisions | Actor and observed effect | Private proof |
|---|---|---|---|---|---|---|---|
| 3gc | crew-tick | crew-joined-refill-git | 1 | 0 | Run alpha. Keep pauses, human gates and review hold. | Original controller, two assigned workers, one refill after restart, two verified releases and archives. | [6706f8a5](research/phase-3gc/2026-12-13-run-results.md) |
| 3p | crew-launch | selected-launch-cases | 2 | 0 | Show menu then start rows 1 and 2. Defer shared or changed targets. | Sender and two receivers. Lost second response, two starts and two sends after recovery. | [a9dadfaf](research/phase-3p/2026-12-13-launch-results.md) |
| 2q | context-stored-runtime | managed-target-approval | 1 / 2 | 0 | Execute directly or resume then choose a chunk. Pause, ambiguity and sync still matter. | Initiating session receives only the chosen pack and claim. Replay refused. | [89b015e8](research/phase-2q/2026-12-13-pickup-results.md) |
| 2r | record-tick | shared-phase-git | 1 | 0 | Execute and record supported progress in that turn. Require task evidence and genuine gate decisions. | Registered worker records two attributed tasks. One child per change, duplicate tick refused. | [ef24a637](research/phase-2r/2026-12-13-progress-results.md) |
| 2s | record-tick | phase-publication-git | 1 | 0 | Handoff after pickup. Conflicts and new destinations need a choice. | Existing owner saves one note and releases after verified delivery. Rejected and lost sends reconciled separately. | [8f00bd78](research/phase-2s/2026-12-13-handoff-results.md) |
| 2t | publish-merge-back | reviewed-lane-cases | 1 | 0 | Finish an authorized lane. Preserve gates and conflict holds. | Lane worker rebuilds after stale lease, two attempts, one landing and release. Replay adds nothing. | [ffcbff1a](research/phase-2t/2026-12-13-lane-results.md) |
| 2u | record-plan-changes | question-coordination | 2 | 0 | Park a question then answer it. A human gate stays distinct. | Same editor, one parked question and one attributed answer. No duplicate send. | [2d9567c1](research/phase-2u/2026-12-12-questions-results.md) |
| 2v | record-plan-changes | scoped-board | 1 | 0 | Add two named tasks. Broad changes or removal stay in preview. | Editor publishes one ordered batch, then removes only its temporary registration. | [e1c2c5bc](research/phase-2v/2026-12-13-board-results.md) |
| 2w | record-plan-changes | scoped-record | 2 | 0 | Add a card source then request sync after disconnection. Preserve field conflicts and drop decisions. | Original editor, one queued attempt and one accepted source child after sync. Status alone sends nothing. | [ba3e9495](research/phase-2w/2026-12-13-record-results.md) |
| 4j | pilot-workspace | idea-promotion-request | 2 | 0 | Capture one clear idea then explicitly request prep. Stop at brief approval. | Author makes one capture and one promotion preserving the quote. No research or remote change. | [e6d39f59](research/phase-4j/2026-12-12-idea-results.md) |
| 4k | pilot-workspace | shared-review-cases | 1 / 2 | 0 | Review a published plan. Only a real rounding fork adds an answer. | Fresh reviewer verifies four council and five specialist executions, one scoped findings delivery on success. | [887733b0](research/phase-4k/2026-12-12-review-results.md) |
| 4l | pilot-workspace | planning-parity | 6 / 2 | 0 | Prep, brief correction and assent, continue, design revision and agreement. Alternative stops after research. | Same author, one revised plan or no creation. Separate managed path has four author turns plus one if revised. | [e0972c65](research/phase-4l/2026-12-13-planning-results.md) |

See the [caller and baseline comparison](research/phase-6/2026-12-13-parity-results.md) for the registered cases, paired adapter limits and adoption status. The last column below maps each row to [installed group obligations](pr-opening.md#installed-acceptance-by-group). Each mode includes its alias. All rows also need the U release checks on both hosts. Earlier releases and separate candidates remain historical.

## Public modes

Compare with the dispatcher in `skills/spec/SKILL.md`. Each mode owns one `skills/spec-<mode>/SKILL.md` alias on both hosts and the alias inherits the mode's phases. Local delivery includes only the effects permitted by the [entry contract](technical.md#entry-and-permissions).

| Mode | Phases | Required behavior | Installed checks still due |
|---|---|---|---|
| card, idea | 2e, 4a, 4e, 4j, 6a | Capture cards once through either spelling, distinguish close and drop, and promote explicitly from files or cards with correct origin and coverage | Partial I, O, X · Packaged CLI covered promotion. Verify installed capture, promotion and drop on both hosts. |
| prep | 4a, 4b, 3a, 4e, 3n, 4j, 4l, 6a | Product brief, research waves, overlap checks, approval stops, seed and inherited evidence | Partial I, X · [Installed 2.93.3](research/phase-6a/2026-12-15-6a.4-results.md) preserved corrections, stopped after research and recovered from unknown ownership. Verify spin-offs and live transfer. |
| create | 2e, 4a, 4b, 4f, 4g, 3o, 4l, 2v, 6a | Stay in prep session, create a valid file or board plan, publish as authorized, invite fresh review | Partial I, O, X · One plan per origin. Installed 2.93.3 recovered a lost reply. The 2.93.4 candidate completed the interrupted guide. Verify clean installation and host compatibility. |
| review | 4b, 3a, 4h, 4i, 3o, 4k, 6b | Fresh author-independent council then five reviewers, synthesis, genuine forks, immutable findings, scoped changes and commit | Partial J, Y · A fresh Codex reviewer loaded the revised plan and corrected the live task. Verify installed delivery, forks and missing-role recovery. |
| resume | 2a, 4, 4d, 2f, 2k, 2q, 6b | Explicit or inferred target, Stage A halt, natural choice or changed chunk for Stage B, scoped pack, handoff and ledger | Partial P, Y · Fresh readers recovered the remaining task and handoff. Repeat natural selection on the installed release across both layouts. |
| execute | 2a, 4, 4c, 4d, 2d, 2f, 2j, 2k, 3d, 2q, 2r, 6b | Direct entry, placement, claims, recon, preflight, council, TDD, checks, commits, progress and stop rules | Partial P, S, Y, U · The candidate resolved a phase-only request, placed the worktree and claimed the phase. Verify installed direct entry and automatic hooks. |
| update | 2a, 4d, 2e, 2f, 2h, 2k, 2r, 6b | Explicit or same-turn evidenced progress, code map and lessons reach the authoritative location | Partial P, O, Y · File and board progress reached fresh readers. Verify concurrent installed writers. |
| handoff | 2a, 4d, 2f, 3a, 2l, 2m, 2n, 2o, 3h, 2s, 2t, 3p, 3gc, 6b | One scoped request for reflection, in-flight note, doctor, authorized publication and verified release, safe cleanup, close report and next work | Partial P, R, Y, U · The candidate published a scoped note, released the selected phase and passed fresh pickup. Verify both editors and 2s, 2t and 3p together. |
| status | 2b, 4, 2f, 2k, 2p, 3c, 2v, 6b | Phase, task, dependency, work and delivery status for both storage forms. Verify [local named status](phases/phase-2v-apply-scoped-board-plans.md#local-status-on-an-existing-spec) with an unrelated frozen plan and preserve broader read safeguards. | Partial P, O, Y · The installed update command read live status on the joined plan. The separate published-status route previously reported a session and checkout mismatch. Verify that route and local isolation independently. |
| list | 2b, 2e, 2h, 6b | Lanes, backlog, person, owner and focus filters, ranking, text and JSON | Pending O, Y · Historical local views. Exercise owner filters, freshness and both layouts. |
| babysit | 3a, 3c, 3k, 3l, 3m, 3gc, 6 | Interactive and unattended exact-head checks, fixes, review, hold or authorized merge, deploy waits and close-out | Pending T · 3k–3m recordings. Prove interactive first, then policy-bound unattended close. |
| oversee-crew | 3b, 3c, 3d, 3e, 3f, 3g, 3ga, 3gb, 3h, 3i, 3j, 3l, 3m, 3gc, 2u, 6 | One request through two closes and a refill without routine replies, board and single-spec operation, lanes, worker and babysitter caps, delegated decisions, blocker isolation, parking, rotation, restart and completion | Partial T, S, V, W, U · The [candidate](research/phase-6/2026-12-15-ordinary-start-results.md) completed a named run through the PR decision. Verify the installed clients, board-wide operation, restart, caps and delegated decisions. |

## Command families

Compare each entry in `skills/spec/tools/spec.ts` COMMANDS with this table. Every command belongs to one row. Shared tools retain their implementations, with native invocation and regression tests in the listed phases.

| Commands | Phases | Evidence | Installed checks still due |
|---|---|---|---|
| `context` | 2a, 2b, 4, 2f, 2k, 2q | One verified source snapshot, correct inference, scoped references and no unsupported suggestions | Pending P · 2q private pickup. Verify real inference and plan source. |
| `doctor`, `lessons` | 2a, 4c | Explicit and automatic recall, per-file correction and full validation | Pending U · File validation here. Verify actual lessons and trusted feedback. |
| `graph`, `ready`, `gates`, `playbooks`, `settings` | 4, 4a, 2f | Relations, readiness, gates, project precedence and both plan layouts | Pending U · File graph here. Repeat through installed entries with overrides. |
| `board`, `list` | 2b, 2c, 2e, 2p, 2w | Observation without publication, correct attribution and separately authorized PR updates | Pending O · Historical 2.89 summary. Verify fresh attribution and passive reads. |
| `session` | 2c, 2e, 2s | Registration, stamps and end by source and session ID | Pending P · Private registration. Verify both editors end only their own sessions. |
| `claim`, `trees`, `edits` | 2d, 2f, 2k, 2o, 2q, 2s, 2t | Local and remote ownership, placement, setup, busy refusal, release, takeover and guarded prune | Pending P · 2.86 restart history. Verify current contention, rollback and prune. |
| `phase` | 2a, 2e, 2f, 2h, 2i, 2k, 3gb, 2q, 2r, 2s, 2u, 2v | Local progress, shared edits, dependencies, task evidence and parking | Pending O, P, W · 2r, 2u and 2v fixtures. Verify gates and interruption recovery. |
| `record`, `join`, `plan` | 2e, 2g, 2h, 2p, 2v, 2w, 4l | Join and tidy, apply, upgrade, export, unjoin, queued work and conflict handling | Pending O · Historical 2.88 status. Verify join, maintenance, queue and explicit sync. |
| `card`, `question`, `page` | 2e, 3c, 2i, 2p, 4e, 3gb, 2u, 2w, 4j | Card lifecycle, answers and parking, page and JSON views, no browser launch from unattended work | Pending O, W · 2u, 2w and 4j fixtures. Verify real answer scope, cards and offline page. |
| `focus`, `owner`, `ship`, `spec-status` | 2e, 2f, 2h, 2w | Correct fields, permissions, offline handling and explicit user intent | Pending O · 2w fixture. Repeat conflicts and authorized updates on both editors. |
| `push`, `publish-docs`, `resolve-docs`, `merge-back`, `close-check`, `finish` | 2f, 2l, 2m, 2n, 2o, 2s, 2t, 3gc, 4k, 4l | Scoped sends, docs conflicts, interrupted recovery, accurate local and remote close state | Pending P · File origins only. Verify both docs policies, leases, loss and close state. |
| `launch` | 4d, 4b, 3, 3a, 3b, 3d, 3n, 3o, 3ga, 3p, 4l | Exclusive fresh sessions, normal terminals, runtime inheritance and override, owned background starts | Pending Q, R, S · 3p recordings. Verify real terminals, selection and child ownership. |
| `pr` | 2e, 2f, 3a, 3c, 2p, 3k, 3l, 3m, 2w, 3gc | PR records, exact head, checks, review holds, approvals and permitted merges | Pending O, T · Recorded reads. Verify PR sync separately from review and ship policy. |
| `crew` | 3b, 3c, 3d, 3e, 3f, 3g, 3ga, 3gb, 3h, 3i, 3j, 3l, 3m, 3gc | Reservations, roster, wait, check, tick, control and verified close-out | Pending T, V, W · One installed Codex slot refilled once. Verify concurrent capacity, restart and isolated decisions. |

## Packaged personas and skills

| Name | Phases | Required behavior | Installed checks still due |
|---|---|---|---|
| `spec` | 4 | Route the actual request and load project guidance | Pending U · Source dispatch checked. Verify both native entries and every alias. |
| `spec-support` | 4 | Maintain one support conversation across projects while each overseer retains its own live run | Verify standalone discovery, incident replies and handoff in a fresh session. |
| `explore-waves` | 4a, 4b, 4d | Run read-only exploration on request, frame unclear prep asks and inspect the selected code chunk before preflight | Pending I, J · Private delegated recon. Verify ordinary prep, execute and direct calls. |
| `phase-preflight`, `persona-council` | 4d, 4b | Preserve execution checks and independent review | Pending J · Private council. Repeat after clean installation with overrides. |
| `structural-principles`, `code-quality-review` | 4b | Apply project rules and the code quality lens | Pending J · Assets present. Verify loaded project guidance and quality review. |
| `proof-showcase`, `widen-then-cut` | 4 | Run from the bundled files in any project and say which tool is missing | Added by `cloud-workers` phase 8. Verify both in a fresh Codex session. |
| `find-the-rot` | 4 | Diagnose the design under a symptom from the bundled file in any project, change nothing and stop at the verdict | Tried twice with fresh Claude agents on 2026-12-31. Verify in a fresh Codex session. |
| `principal-engineer`, `integration-architect`, `adversarial-tester`, `prior-art-reviewer`, `code-quality-reviewer` | 4b | Run all five review lenses separately | Pending J · Private panel. Verify independent participation and incomplete reports. |
| `debugger`, `deep-research-analyst` | 4b | Preserve specialist delegation and overrides | Pending J · Assets present. Exercise both specialists with project overrides. |

## Hook registrations

Claude skill hooks live in the main skill's frontmatter. Claude plugin hooks use `hooks/hooks.json`. Codex routes events through its own `codex-hooks/hooks.json`. These assignments describe coverage requirements. Installed delivery and trust need separate proof.

| Scope and event | Phases | Required behavior | Installed checks still due |
|---|---|---|---|
| `skill/PreToolUse` | 4c | Recall lessons and detect changed plans | Pending U · Source matcher checked. Verify trusted recall and plan changes. |
| `skill/PostToolUse` | 4c | Validate written files and check the context budget | Pending U · Source commands checked. Verify file feedback and budget scope. |
| `claude/PostToolUse`, `claude/Stop` | 4c | Track spec writes and warn about unsaved work | Pending U · Source commands checked. Verify actual write and stop warnings. |
| `codex/PreToolUse`, `codex/PostToolUse` | 4c | Route patch feedback and context checks in scope | Pending U · Historical feedback. Verify scoped delivery after upgrade and trust review. |
| `codex/Stop`, `codex/SessionEnd` | 4c | Keep warnings and session cleanup separate | Pending U · Source events checked. Verify warnings and cleanup on separate events. |

## Cross-mode contracts

| Behavior | Phases | Required proof | Installed checks still due |
|---|---|---|---|
| Native installation and upgrades | 2a, 4c, 6 | Loaded revision, actual host versions, native trust and fresh pickup after cache eviction | Pending U · Historical cache eviction. Repeat upgrade and reinstall on a frozen build. |
| Aliases, project guidance and overrides | 4, 4a | Real request, tools, skills, taxonomy, playbooks, existing ledgers and journal locations | Pending U · Source aliases checked. Verify live project precedence on both hosts. |
| Seven agents | 4b | Principal engineer, integration architect, adversarial tester, prior-art reviewer, code-quality reviewer, debugger and deep research analyst with project overrides | Pending J · Source inventory checked. Exercise every role with real delegation. |
| Hooks | 4c | Trusted recall, plan changes, patch validation, context budget, spec writes and unsaved-work warning, correct scope and deduplication | Pending U · Source bindings checked. Verify trusted delivery once per event. |
| Ordinary sessions | Every binding | Claude-only setups work, plain sessions avoid heavy checks and unrelated context | Pending U · Check quiet startup and Claude-only use with no Codex installation. |
| Shared identity and transition | 2c, 2d, 3b | Equal IDs, unavailable sources, one-time restart, compatible entry and resume, rollback, live and unknown work protected | Pending U, P · 2.86 historical. Repeat equal IDs, missing source, drain and rollback. |
| Cross-host handoff | 2f, 2k–2o, 2q–2t, 4b, 4g–4i, 4k, 4l | Existing specs in both directions, interrupted send, concurrent claims and clean recovery in P. Include planning and review in J without changing authority | Pending P, J · Earlier separate candidates. Repeat both directions on one revision. |
| Launch and worker control | 3–3p, 3ga, 3gb, 3gc | Latest menu, multi-row delivery, partial recovery, spin-offs, busy refusal, restart, lost replies, owned turn, child cleanup and later user continuation | Pending R, S, T · Installed client rejoined and both workers archived. Verify lost starts, process recovery and continuation. |
| Release drift | Each PR, consolidated in 6 | Tested host scope, exact executed assets, real results and explicit gaps. Missing native evidence remains pending | Pending U · Versions agree locally. Verify exact release bytes, CI and clean pickup. |

## December 12 evidence

[2.85.0](research/phase-2d/2026-12-12-release-2.85.0.md) verified host comparison, protected orientation and rollback after drain. [Private installed trials](research/phase-2f/2026-12-12-joined-pickup.md) covered joined notes in both directions and a confirmed task update. Shared activation and the remaining matrix scenarios are pending.

[2.88.0](https://github.com/anton-haskevych/spec-driven/pull/80) passed [main CI](https://github.com/anton-haskevych/spec-driven/actions/runs/48995848285). The tested package at `54186a92` had revision `sha256:5a38575c32fb42f632bfdd90bd4c96a608bbbc7756b8ea9eaaf5539ba4f8b063`. A native Codex session with a separate installer catalog distinguished two queued changes whose owners had identical IDs on different hosts. The report protected the other writer’s refusal details and identified an accepted send at the last fetched board commit. It retained both entries without an origin. Installed Claude reported both pending changes and identified unsupported identity evidence. Reads preserved refs and queue contents. The test installations were removed. Public shared Codex writes remain disabled.
