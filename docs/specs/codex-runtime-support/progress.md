# Claude Code and Codex — Progress

> On the board since 2026-12-15. This list is frozen; the board is the source.

## Success metrics

- One scoped request carries routine work through verified close and refill. Only genuine decisions interrupt the user.
- Either host can continue the other's work from the same spec, board and handoff with existing approvals.
- Every row in workflow-parity.md has installed evidence and Claude regression coverage.
- Uncertain ownership protects work. Ordinary chats stay quiet.

## Assignment priority

The [2.92.0 release record](research/phase-6/2026-12-14-release-2.92.0.md) distinguishes publication from installed behavior. Earlier checked rows include private fixture results. Measure remaining work by these three user outcomes.

| Order | User outcome | Release baseline |
|---|---|---|
| 1 · [6b](phases/phase-6b-review-and-continue.md) | Resume existing work, execute, update and hand off, then continue in either host | 2.93.0 candidate reaches the shared context and commands. Verify installed pickup, independent review and both directions of transfer. |
| 2 · [6a](phases/phase-6a-plan-in-the-project.md) | Turn an idea into a plan on this project's board, from the usual checkout | Ordinary planning is available. The [cross-host comparison](in-flight/phase-6.md) remains open. |
| 3 · [6](phases/phase-6-compatibility-gates.md) | [Run a crew from Desktop or CLI](phases/phase-6-compatibility-gates.md#start-an-existing-spec-from-desktop-or-cli), recover and deliver under project policy | Test the existing shared scheduler with a published file plan. Preserve unresolved branch conflicts and verify live crew delivery. |

One implementation owner at a time. Keep related changes together, including removal of duplicate code and tests. A worker can continue across outcomes when the previous result is verified and context allows. On rotation, read the [handoff](in-flight/phase-6.md), current diff and next open phase. Never restart an earlier private trial from its old rank.

## Installed milestone and release readiness

For each row, report the changed behavior, what was removed, the strongest test actually run and the remaining gap. Check it off only after the ordinary installed path works. Track public availability separately in [release checks](pr-opening.md#public-delivery). Preserve pending work if a required live check is unavailable.

## Phases

- [x] Phase 1 — Runtime contracts and Claude compatibility baseline → `phases/phase-1-runtime-contracts.md`
- [x] Phase 2 — First usable local Codex execute and handoff → `phases/phase-2-session-ownership.md`
- [x] Phase 2a — Restore the installed Codex workflow → `phases/phase-2a-current-host.md`
- [x] Phase 4 — Bind the shared skills to Codex → `phases/phase-4-native-workflow.md`
- [x] Phase 4c — Deliver automatic feedback on edits → `phases/phase-4c-native-hooks.md`
- [x] Phase 4d — Continue an existing spec in a fresh local session → `phases/phase-4d-local-cycle.md`
- [x] Phase 2b — Read shared project state without publishing → `phases/phase-2b-shared-coordination.md`
- [x] Phase 2c — Recognize sessions across both hosts → `phases/phase-2c-session-identity.md`
- [x] Phase 2d — Protect claims and worktrees across hosts → `phases/phase-2d-ownership.md`
- [x] Phase 2e — Register a crew and record one attributed task → `phases/phase-2e-board-writes.md`
- [x] Phase 2f — Recover a saved handoff note → `phases/phase-2f-cross-runtime-handoff.md`
- [x] Phase 3 — Deliver one explicit execute request → `phases/phase-3-session-lifecycle.md`
- [x] Phase 3a — Route numbered execution choices → `phases/phase-3a-continuation.md`
- [x] Phase 3b — Establish capacity without forbidden probes → `phases/phase-3b-managed-workers.md`
- [x] Phase 3c — Report one crew’s work and holds → `phases/phase-3c-crew.md`
- [x] Phase 2j — Check writer participation before discovery → `phases/phase-2j-check-writer-participation-before-discovery.md`
- [x] Phase 2k — Resume and update one shared phase → `phases/phase-2k-resume-and-update-one-shared-phase.md`
- [x] Phase 3d — Launch a council-capable phase worker → `phases/phase-3d-launch-a-council-capable-phase-worker.md`
- [x] Phase 3e — Reconnect to the assigned worker turn → `phases/phase-3e-reconnect-to-the-assigned-worker-turn.md`
- [x] Phase 3g — Start one joined Codex crew → `phases/phase-3g-start-one-joined-codex-crew.md`
- [x] Phase 3ga — Shared worker capacity → `phases/phase-3ga-shared-worker-capacity.md`
- [x] Phase 3gb — Autonomous decision-making and blocker isolation → `phases/phase-3gb-autonomous-decision-making-and-blocker-isolation.md`
- [x] Phase 2l — Resolve a managed sync conflict → `phases/phase-2l-resolve-a-managed-sync-conflict.md`
- [x] Phase 2m — Publish an interrupted handoff exactly once → `phases/phase-2m-publish-an-interrupted-handoff-exactly-once.md`
- [x] Phase 2n — Publish a reviewed lane merge → `phases/phase-2n-publish-a-reviewed-lane-merge.md`
- [x] Phase 3f — Close only the owned worker and its children → `phases/phase-3f-close-only-the-owned-worker-and-its-children.md`
- [x] Phase 2o — Release a completed handoff safely → `phases/phase-2o-release-a-completed-handoff-safely.md`
- [x] Phase 3h — Refill a slot after a verified handoff → `phases/phase-3h-refill-a-slot-after-a-verified-handoff.md`
- [x] Phase 3i — Recover concurrent crew reservations → `phases/phase-3i-recover-concurrent-crew-reservations.md`
- [x] Phase 3j — Schedule board-wide work and parked decisions → `phases/phase-3j-schedule-board-wide-work-and-parked-decisions.md`
- [x] Phase 2g — Round-trip a joined plan → `phases/phase-2g-round-trip-a-joined-plan.md`
- [x] Phase 2h — Apply an approved board change once → `phases/phase-2h-apply-an-approved-board-change-once.md`
- [x] Phase 2i — Resolve a board question by ID → `phases/phase-2i-resolve-a-board-question-by-id.md`
- [x] Phase 2p — Separate PR observation from board publication → `phases/phase-2p-separate-pr-observation-from-board-publication.md`
- [x] Phase 3k — Open a verified interactive PR babysitter → `phases/phase-3k-open-a-verified-interactive-pr-babysitter.md`
- [x] Phase 3l — Own a background PR babysitter → `phases/phase-3l-own-a-background-pr-babysitter.md`
- [x] Phase 3gc — Run a crew from one request → `phases/phase-3gc-run-one-crew-request.md`
- [x] Phase 3m — Run unattended PR close-out → `phases/phase-3m-run-unattended-pr-close-out.md`
- [x] Phase 4a — Recover an approved planning session → `phases/phase-4a-local-planning.md`
- [x] Phase 4b — Resolve independent review roles → `phases/phase-4b-review-agents.md`
- [x] Phase 4e — Capture and promote an idea → `phases/phase-4e-capture-and-promote-an-idea.md`
- [x] Phase 4f — Create a valid plan from approved prep → `phases/phase-4f-create-a-valid-plan-from-approved-prep.md`
- [x] Phase 4g — Publish a managed plan → `phases/phase-4g-publish-a-managed-plan.md`
- [x] Phase 4h — Run an independent review panel → `phases/phase-4h-run-an-independent-review-panel.md`
- [x] Phase 3n — Route a spin-off into fresh prep → `phases/phase-3n-route-a-spin-off-into-fresh-prep.md`
- [x] Phase 3o — Route a fresh review request → `phases/phase-3o-route-a-fresh-review-request.md`
- [x] Phase 4i — Deliver shared review findings → `phases/phase-4i-deliver-shared-review-findings.md`
- [x] Phase 3p — Launch the selected sessions once → `phases/phase-3p-deliver-selected-launches.md`
- [x] Phase 2q — Resume by intent and execute directly → `phases/phase-2q-resume-by-intent.md`
- [x] Phase 2r — Record supported progress in the current turn → `phases/phase-2r-record-authorized-progress.md`
- [x] Phase 2s — Complete a scoped file or joined handoff → `phases/phase-2s-complete-scoped-handoff.md`
- [x] Phase 2t — Merge back a permitted lane once → `phases/phase-2t-merge-back-authorized-lanes.md`
- [x] Phase 2u — Ask, park and resolve a question once → `phases/phase-2u-ask-and-park.md`
- [x] Phase 2v — Apply an explicit board plan change once → `phases/phase-2v-apply-scoped-board-plans.md`
- [x] Phase 2w — Apply requested fields, cards and sync once → `phases/phase-2w-update-fields-cards-and-sync.md`
- [x] Phase 4j — Capture a clear idea and start requested prep → `phases/phase-4j-capture-clear-ideas.md`
- [x] Phase 4k — Review independently and ask only at real forks → `phases/phase-4k-review-real-forks.md`
- [x] Phase 4l — Keep genuine planning decisions in one session → `phases/phase-4l-plan-with-real-decisions.md`
- [ ] Phase 6a — Plan in the project checkout → `phases/phase-6a-plan-in-the-project.md`
- [x] Phase 6b — Review and continue in either host → `phases/phase-6b-review-and-continue.md`
- [ ] Phase 6 — Run and recover a crew through delivery → `phases/phase-6-compatibility-gates.md`

Withdrawn: Phase 5 — native hosts own updates → `phases/phase-5-release-updates.md`
