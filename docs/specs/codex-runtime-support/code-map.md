# Code map

> **Partly retired, December 22, 2026.** Phase 1 of [fast-spec-operations](../fast-spec-operations/phases/phase-1-remove-unused-code.md) deleted code that nothing ran. A row below that names a missing file is history. `git log --diff-filter=D -- <path>` finds the commit that removed it.
>
> | Retired | Where it was | Used instead |
> |---|---|---|
> | The `--legacy-project` pilot | `runtime/pilot-workspace.ts`, `installed-local-cycle.md` | [Ordinary invocation](../../../skills/spec/native-entry.md#ordinary-invocation) |
> | Private request flows for planning, review, publication, release, questions, cards and fields | most of `runtime/codex/*-request.ts` and `commands/managed-*.ts`, `native-review.md` | The ordinary `spec.ts` commands through `codex.ts` |
> | The joined crew scheduler and its controllers | `runtime/codex/joined-*`, most of `crew/managed-*` | `crew tick` |
> | PR-hold code | `launch/interactive-hold.ts`, `launch/held-*.ts`, `runtime/codex/held-status.ts` | `pr hold`, `pr merge` and babysit |
> | Interactive receivers and numbered menus | `runtime/codex/{held-receiver,interactive-receiver,launch-witness}.ts`, `launch/numbered-choice.ts` | `launch` |
>
> Still live: writer recovery (`codex.ts --recover-writers`), `--observe`, `record-status.ts`, and the readers of receipts that older sessions saved.

Use 2.90.0 at `b92f5c1f` as the refactor baseline. `T/` means `skills/spec/tools/`. Earlier rows describe implementation history beginning at 2.70.4.

## Phase starting points

Start recon here and follow the actual request to its result. File lists throughout the phase entries are discovery hints. The worker may change all relevant files in the authorized checkout, including callers, shared test registrations, hooks and docs. Schedule real collisions by lane. Keep unrelated edits untouched. See [phase ownership](design.md#one-session-worker-contract).

| Related phases | Starting points under `T/` | Result consumed by other phases |
|---|---|---|
| 6a | `codex.ts`, `runtime/codex/ordinary-planning.ts`, `runtime/legacy-writer.ts`, `dispatch.ts`, `playbook/settings.ts`, `commands/plan.ts`, `plan/board-base.ts`, `tests/ordinary-planning.ts` | Ordinary prep through one board plan. Check [ownership refusal and retry](ledger/gotcha-ordinary-planning-recovery.md) separately from lost publication replies. |
| 6a | `hooks/spec-file-check.ts`, `hooks/frozen-plan-edits.ts`, `commands/doctor-file.ts` | Validate the first guide after board creation while retaining feedback on conflicting status, owner, focus and ship edits. |
| 6b | `runtime/codex/ordinary-{context,work}.ts`, `commands/{claim,phase/park,question/answer,phase/task}.ts`, `plan/{ops/task,plan-intents}.ts` | Resolve pending work, preserve uncertain ownership, scope questions and compare reviewed wording through replay |
| 6b | `tests/{ordinary-commands,ordinary-planning,phase-task.test,claim-command.git.test}.ts` | Fresh checkout pickup, review of the created plan, concurrent corrections and a lost release reply |
| 6 · Selection | `commands/context.ts`, `runtime/codex/ordinary-{context,work}.ts` | Resolve phase hints before placement and keep release scoped to the selected phase. |
| 6 · Desktop | `runtime/codex/{desktop-caller,probe,verify-session,entry}.ts`, `tests/desktop-caller.test.ts` | Match the calling app and original project. Validate the explicit clone separately for isolated execute. |
| 6 · Crew | `runtime/codex/{ordinary-crew,native-crew}.ts`, `crew/{overseer,machine-participants}.ts`, `tests/{crew-overseer,crew-native-host}.test.ts` | Verify the controller before dispatch, preserve absent owners and account for empty legacy runs. |
| 6 · Delivery | `commands/crew/spec-branch.ts`, `crew/branch-history.ts`, `pr/groups.ts`, `runtime/codex/worker-start-native.ts`, `tests/crew-ordinary-git.ts` | [Ordinary startup](research/phase-6/2026-12-15-ordinary-start-results.md) covers historical branches, effective handoffs and refill through the review hold. |
| 2e, 2g–2i, 2p | `commands/managed-board.ts`, `plan/`, `record/`, board actions and questions | Verified registration, progress, plan version and pending changes |
| 2p | `runtime/codex/{page-request,record-status,coordination-request,pr-sync-request,paired-pr-sync}.ts`, `plan/{export-source,pr-sync-send}.ts` | Read recorded PRs, local export paths and pending work. Under 2w only the explicit linked status request enters managed publication. |
| 2f, 2j–2o | `runtime/codex/{managed-entry,native-joined-handoff,writer-pair,writer-host}.ts`, `publish/`, `close/` | Verified selection, publication, close and released claim |
| 2m | `runtime/codex/{phase-dispatch,phase-handoff,phase-note-reconcile,phase-approval,phase-publication}.ts`, `commands/phase-send.ts` | Separate approved publication, exact destination readback and retained claim |
| 2n | `runtime/codex/{coordination-request,lane-request,lane-publication}.ts`, `publish/managed-lane*.ts` | Reviewed merge, executed gates, one reserved send and exact readback |
| 2o | `runtime/codex/{coordination-request,phase-release,lane-release,release-decision}.ts`, `commands/{handoff-release,release-check}.ts`, `claims/managed-store.ts` | Separate release decision, guarded claim and registration cleanup, exact readback and mirror recovery |
| 3 | `commands/launch.ts`, `launch/{interactive,managed,managed-terminal,managed-terminal-state}.ts`, host receivers | Placement and delivery result, including unknown outcome |
| 3a, 3k, 3n | `launch/{routing,continuation-entry,interactive-pr,interactive-hold}.ts` and numbered choices | Revalidated target, selected host and PR decision |
| 3o | `launch/{interactive-request,private-review}.ts`, `runtime/codex/{planning-request,planning-review,interactive-controller-run,review-launch,pickup-native,review-history}.ts` | One local review in a fresh named root. Recover the selected first turn under the original invitation and pickup. |
| 3b, 3d–3f, 3i, 3l | `crew/worker-*`, `crew/reservations*`, `runtime/codex/crew-registry*`, native worker adapters | Source coverage, capacity, owned handle and lifecycle evidence |
| 3c, 3g–3j, 3m | `crew/managed-*`, `commands/crew/`, `runtime/codex/crew-entry*`, crew status | Scheduling and verified close-out using 3b's evidence |
| 3h · T | `runtime/codex/{joined-follow,joined-close,worker-record-changes,worker-publication,worker-trial,release-decision}.ts`, `crew/{managed-wait,managed-tick,crew-line}.ts` | Original dispatch, W decisions, verified release and archive, durable close before fresh scheduling |
| 3l · interactive recovery | `launch/{pr-inspection,interactive-request-host}.ts`, `runtime/codex/{held-receiver,host-restart,writer-project,writer-project-local}.ts` | Approval bytes and occupied receiver checks before held reconciliation |
| 3l · T | `runtime/codex/{joined-selection,joined-pr,crew-confirmation,worker-start,worker-restart}.ts`, `crew/held-pr-close-out.ts` | Named held PR selection, exact outbound input, retained reservation and independently verified review hold |
| 3i · T | `crew/{reservations,reservation-instance,background-admission}.ts`, `runtime/codex/{joined-selection,crew-confirmation,worker-dispatch,joined-close}.ts` | Per-run budgets, sibling identity through replacement, confirmed lane recovery and admission against outstanding sends |
| 3j · T | `crew/{scope,managed-world,managed-tick-picks}.ts`, `commands/crew/tick.ts`, `runtime/codex/{joined-crew,joined-selection,joined-controller,crew-controller-record,world-schedule,worker-record-changes}.ts` | Board and named runs, per-spec choice and ship policy, peer decisions and conditional restart. See [proof](research/phase-3j/2026-12-12-board-results.md). |
| 3ga · V | `crew/{managed-run-capacity,reservations,worker-authority}.ts`, `commands/crew/launch-session.ts`, `runtime/codex/crew-registry*.ts` | Verified participants and atomic reservation across repositories, shared by both hosts |
| 3gb · W | `crew/{managed-worker-question,managed-decisions,intervention,decision-notice,managed-tick-picks}.ts`, `runtime/codex/{crew-entry-control,worker-decision}.ts`, `commands/managed-plan-edit.ts` | Decision, timed review or precise hold, with independent progress and one safe continuation |
| 4j · I | `runtime/codex/{idea-request,idea-source,idea-card-request,planning-entry}.ts`, `backlog/idea-intent.ts`, `cards/idea.ts`, `commands/managed-cards.ts` | Single-turn capture and recovery, explicit saved-source prep, separate brief stop. [Private caller evidence](research/phase-4j/2026-12-12-idea-results.md). |
| 4l · I | `plan/planning-intent.ts`, `runtime/codex/{planning-request,planning-presentation,planning-revision,planning-decisions,publication-request,published-review,author-review,review-entry-native,plan-apply}.ts` | [Planning through fresh review](research/phase-4l/2026-12-13-planning-results.md). Bind actual decisions to the shown revision and deliver only within the selected scope. |
| 4a, 4b, 4e–4i | 4a and 4e–4g own planning. 4b and 4h–4i own reviewer assignment, independence and results | Prep and review routes for 3n and 3o |
| 4g | `runtime/codex/{planning-request,publication-request,author-bridge,planning-publication,plan-apply,plan-attempt}.ts`, `tests/{managed-plan-request,board-plan-attempt}.ts` | Approved file snapshot or new stamped board batch, exact delivery and lost reply recovery |
| 4h | `runtime/codex/{planning-request,review-entry,review-replay,review-checkpoint,review-order,review-bridge}.ts`, `tests/planning-review-cases.ts` | Reserved private receiver through one verified findings-only child. Keep shared delivery in 4i. |
| 4i | `runtime/codex/{published-review,review-witness,review-recipient,review-publication-request,managed-review-result}.ts`, `publish/review-attempt.ts` | [Private findings delivery](research/phase-4i/2026-12-12-delivery-results.md) and independent readback of a recorded attempt. |

### CP1 overlap

Use the [CP1 decision](ledger/decision-confirmation-parity.md) for current authority. Earlier approval paths above describe private implementation evidence. The phase entries trace each caller. Before assignment compare actual edits, including test registrations. Sequence conflicting changes and refresh from the verified combined tip. These are coordination notes, not additional prerequisites.

| Owners | Shared work under `T/` |
|---|---|
| 3gc T, 3m T | `runtime/codex/joined-*.ts`, `crew/managed-*.ts`, held PR checks and `tests/crew-tick.git.test.ts`. 3m consumes the corrected run. |
| 3gc T, 2r–2t P | Worker progress and note, `runtime/codex/{phase-binding,phase-dispatch,phase-publication,release-decision}.ts`, leases and close evidence. 3gc owns the entire crew case. P covers ordinary file, joined and lane variants. |
| 2q P, 3p R, 2r P | `runtime/codex/{active-capture,native-pickup}.ts` and turn evidence for resume, numbered choices and progress. Preserve distinct meanings of each menu. |
| 4j and 4l I, 4k J, 3p R | `runtime/codex/planning-request.ts`, author and review invitation, launch and review tests. Distinguish capture, prep, creation, fresh delivery and findings. |
| 2u–2w O, 2r–2t P, 4j and 4l I | `runtime/codex/coordination-request.ts`, question, board, card and plan writers. Check shared dispatch, paired readers and registration files before editing. |

### 2j exclusive project

Under `T/`, `runtime/codex/exclusive-project.ts` checks provisioning, occupancy and writer records before catalog reads. `exclusive-session.ts` connects the controller to the session operation in `paired-session.ts`. `runtime/exclusive-writer.ts` and `writer-contract.ts` check the scoped floor for the assigned worker. Follow `joined-controller.ts`, `joined-work.ts`, `joined-follow.ts` and `worker-publication.ts` for restart, updates, release and archive checks. `tests/crew-tick.git.test.ts` registers `tests/crew-exclusive-git.ts` through the joined suite.

### 3gc private caller

Under `T/`, `codex.ts` routes through `runtime/codex/entry.ts` to `runJoinedEntry`. The installed named path builds `JoinedCrew` through `installed-crew.ts`. The earlier 3gc tests supplied the ports. The original request stays bound in `joined-controller.ts`. Follow the per-attempt record through `crew-confirmation.ts`, `joined-selection.ts`, `worker-dispatch.ts` and `joined-follow.ts`. Assigned execute commands enter `joined-work.ts`, then `commands/worker-step.ts` composes the existing ownership, progress and publication commands. `joined-work-release.ts` binds release to that assignment. `joined-close.ts` checks the archive witness after removal. Registration starts at `tests/crew-tick.git.test.ts`. The [proof and limits](research/phase-3gc/2026-12-13-run-results.md) cover the private file-origin path.

### Recovery before landing

The 2.89.0 squash is an ancestor of INT6. Leave the superseded rehearsal alone. Verify actual ancestry, incoming tips, staged layers and local handoffs before each integration. Keep the originals intact. The [INT6 assessment](research/phase-3c/2026-12-12-public-delivery-review.md) describes a historical queue. Use the [current handoff](in-flight/phase-6.md) for remaining work.

- [2n](research/phase-2n/2026-12-12-lane-results.md) recovered the original merge parent and the staged, later and untracked layers. The historical installed driver remains retired. 2m reviewed the additional publication tests against the current tree.
- Reuse the existing 3e dispatch record. 3g startup now uses 3ga capacity. Use 3gb's decision policy in 3h and 3j. Do not infer authority from a status report or a previous answer.
- Keep the integrated planning and review work separate from its outstanding installed and public checks.

## Work to reuse from the old PR B

The branch `feat/codex-runtime-support-pr-b` at `ed3cf55` diverged from `dd063e0`. It has 14 unique commits and was 97 commits behind main at review. Inspect its `docs/specs/codex-runtime-support/in-flight/phase-2b.md`, ledger and tests before 2b. Its eight pieces have fixture evidence only. Keep the original branch and handoff intact. Integrate into current main's logic through a fresh implementation branch.

| Branch work | Reuse target |
|---|---|
| Local claim-list planning, remote document decoding and joins, optional remote composition | 2b reads and 2d mutation tests. Recheck current origin evidence, legacy binding and raw document retention |
| Retained board inputs, session attribution and target attachment | 2b observation and 2c identity. Preserve full-plan ambiguity before filtering |
| In-flight rows and PR attachment | 2b display. Reconcile with joined activity, built phases, current PR groups and missing coverage. Keep one board renderer |

## Current integration points

| Phase | Existing source | Work |
|---|---|---|
| 2a | `T/runtime/codex/{candidate,probe,probe-rpc,transport,scan,decode}.ts` | Verify packaged assets, normal home, bounded loaded threads and [native spawn evidence](ledger/gotcha-recon-fork-metadata.md) |
| 2a | `T/runtime/codex/entry.ts`, `T/runtime/pilot-workspace.ts`, `T/commands/runtime-context.ts` | Recheck [raw worktree membership](ledger/gotcha-pilot-worktree-filter.md), phase paths, identity, coverage and claims for each command |
| 2a | `T/plan/read-plans.ts`, `T/commands/{phase/context,ready}.ts`, `T/spec.ts`, `T/runtime/workflow-capabilities.ts` | Pilot reads stay local with board settings enabled. Cached joined context is readable. Shared changes are refused |
| 2a | `T/tests/codex-fixture.ts`, `T/tests/{codex-entry,codex-packaged-entry,pilot-workspace}.git.test.ts` | [Source verification](research/phase-2a/2026-12-11-source-verification.md) and disposable Git tests. See separate [installed acceptance](research/phase-2a/2026-12-11-installed-local-cycle.md) for the model sessions and 200-thread regression tests |
| 2b | `T/runtime/codex/observe.ts`, `T/commands/{observe,observe-spec}.ts`, `T/board/{load,runtime-board,observed,observed-sessions}.ts` | Read-only native entry, source-qualified sessions, one shared lane renderer, observed PRs, cached and pending warnings |
| 4 | `skills/spec/SKILL.md`, `skills/spec-*/SKILL.md`, `T/codex.ts`, `T/runtime/codex/{invocation,candidate,entry}.ts` | Bind the canonical or alias path and actual arguments to the same package and request parser |
| 4 | `T/runtime/workflow-capabilities.ts`, `T/spec.ts`, `T/commands/{context,doctor,doctor-file,gates,lessons,playbooks}.ts` | [Mode permissions and local advice](ledger/gotcha-native-phase-orientation.md) including the joined warnings in `T/doctor/` and the explicit file checker |
| 4 | `T/context/{project-guidance,select-phase,packs,board-lines}.ts` | Project guide paths, named orientation, scoped playbooks and approval stops. See [source verification](research/phase-4/2026-12-11-source-verification.md) and [installed acceptance](research/phase-4/2026-12-11-installed-acceptance.md) |
| 4c | `.codex-plugin/plugin.json`, `codex-hooks/hooks.json`, `T/hooks/{codex,codex-patch,codex-scope}.ts`, candidate assets | Scoped feedback, patch paths, fallback and [hook review](ledger/gotcha-codex-plugin-hook-review.md) |
| 4d | `skills/spec/installed-local-cycle.md`, `T/runtime/codex/{entry,pickup,pickup-state,pickup-native}.ts` | Reserve a single transition at the handoff commit, verify the independent root and first request, then require a later confirmation turn |
| 2c | `T/runtime/read-sessions.ts`, `T/sessions/{session-doc,facts,list}.ts`, `T/commands/display-board.ts`, `T/board/{session-docs,load}.ts` | Match source, session and machine. Include local registrations and claims in coverage. Keep unavailable sources visible in both displays |
| 2d | `T/runtime/{writer-protection,legacy-writer,pilot-workspace}.ts`, `T/runtime/codex/{entry,pickup-native}.ts` | Check writer floors at legacy entry, pilot discovery and pickup. [Native reentry remains unverified](ledger/gotcha-old-readers-ignore-runtime-claims.md) |
| 2d | `T/claims/{atomic-file,store,origin-claims,remote,remote-take,held}.ts`, `T/commands/claim.ts` | Reject incompatible claims, verify origin and holder, restore only an unchanged local replacement |
| 2d | `T/trees/{acquire,place-system,prune}.ts`, `T/pr/actions/open.ts`, `T/plan/pr-sync-send.ts`, `T/page/serve.ts` | Recheck before effects. Coordinated mixed ownership is still pending |
| 2e | `T/plan/{read-plans,phase-writer}.ts`, `T/record/{read,write,outbox}.ts`, `T/commands/{session,join,plan,question,card,page}.ts` | Use existing shared data and offline semantics |
| 2f | `T/commands/{sync-main,resolve-docs,merge-back,publish-docs,close-check}.ts`, `T/close/`, `T/publish/` | Resume, publish, release and protect unresolved work across hosts |
| 4a–4b | Planning and review mode files, `agents/`, `skills/persona-council/`, `skills/phase-preflight/`, `skills/spec/installed-local-cycle.md` | Same-session prep and creation, independent council and review, all seven personas, full isolated cycle and authorized shared publication |
| 3–3a | `T/commands/launch.ts`, `T/launch/{terminal,command-line}.ts`, `T/pr/` | Placement, terminal selection, routing, spin-offs and interactive babysit |
| 3b–3c | `T/launch/background.ts`, `T/sessions/{agents,transcript}.ts`, `T/crew/{deps,run-state,roster,close-out-run}.ts`, `T/commands/crew/` | Own one worker before connecting crew and PR automation |
| 6 | `T/tests/`, `.github/workflows/plugin-metadata.yml`, `scripts/version.py` | Enforce inventory, packaging, imports and installed evidence |

## Private shared workflow

See [installed handoffs](research/phase-2f/2026-12-11-installed-handoffs.md) for the tested revision and the remaining gates.

| Phase | Files | Responsibility |
|---|---|---|
| 2d | `T/runtime/codex/{writer-pair,workspace-entry}.ts`, `T/sessions/fresh-workspace.ts`, `T/trees/managed-effects.ts` | Check package and workspace evidence under the repository lease |
| 2e | `T/commands/{managed-board,managed-progress,managed-join}.ts`, `T/record/replay.ts` | Bind board changes to current authority and retain evidence across interrupted sends |
| 2f | `T/runtime/codex/{cycle-entry,managed-entry}.ts`, `T/commands/{managed-pickup,managed-sync,managed-handoff}.ts` | Separate orientation, confirmation, synchronization, publication and release |
| 3 | `T/launch/{managed,managed-terminal,terminal-reconcile}.ts` | Verify placement and hold uncertain launch attempts |

## Writer and handoff checks in 2.81.0

| Phase | Files | Behavior |
|---|---|---|
| 2d | `T/runtime/{legacy-writer,writer-contract,writer-state}.ts`, `T/workspaces/coordination.ts` | Preserve concurrent Claude operations and refuse a transition during pending work |
| 2d | `T/runtime/codex/{managed,ownership-entry}.ts`, `T/runtime/claude/managed.ts`, `T/commands/managed-ownership.ts` | Private installed pair checks and qualified claim operations |
| 2e | `T/sessions/board-writer.ts`, `T/record/{write,outbox}.ts` | Recheck identity and generation at record writes |
| 2f | `T/close/plan.ts`, `T/commands/close-check.ts` | Require current board evidence at close when the project uses the record |

## Protections in 2.79.0

| Phase | Files | Scope |
|---|---|---|
| 2d | `T/page/{process,serve,server}.ts`, `T/commands/page.ts` | Verify the detached server generation before answering |
| 2d | `T/trees/{uncommitted,prune,prune-render,managed-effects}.ts` | Check for index flags that hide tracked changes |
| 2f | `T/close/{board,gather,verdict}.ts`, `T/commands/close-check.ts`, `T/trees/lane-facts.ts` | Verify remote refs and pending changes before a close verdict |
| 4b | `T/runtime/codex/{review-commit,review-evidence,personas}.ts`, `skills/spec/native-review.md` | Check declared results and fork dispositions for isolated review tests |
| 6 | `README.md` | Current limits and recovery after a native update |

## Coordination checks in 2.78.0

| Phase | Files | Scope |
|---|---|---|
| 2d | `T/trees/prune-background.ts`, `T/commands/trees.ts` | Reserve before spawn and verify the active cleanup token through completion |
| 2d | `T/claims/{atomic-file,store,managed,managed-owner,managed-store,remote-joins}.ts` | Respect claim locks and compare observed holders and origin generations. Qualified mutations remain disconnected |
| 2d | `T/workspaces/{coordination,list}.ts`, `T/trees/{managed-effects,managed-state}.ts` | Test placement and removal under one repository lease. See [installed checks and limits](research/phase-2d/2026-12-11-release-2.78.0.md) |

## Process checks in 2.77.0

Phase 2d uses `T/sessions/{live,proc-starts}.ts` and `T/trees/{prune,prune-guard}.ts` to check all live processes during cleanup. Keep the display projection separate. See the [installed checks](research/phase-2d/2026-12-11-release-2.77.0.md).

## Partial work in 2.75.0

| Phase | Files | Boundary |
|---|---|---|
| 2e | `T/record/{intent-actor,outbox,overlay}.ts`, `T/sessions/{session-doc,stamp}.ts`, `T/plan/{record-send,record-tick,ops/tick}.ts` | Check queued identity, preserve the author and reject conflicting stamps on existing Claude paths |
| 3 | `T/launch/{interactive,request}.ts`, `T/runtime/claude/{interactive,launch}.ts`, `T/runtime/codex/launch.ts` | Prepare explicit plans from supplied evidence. No new managed launch dispatch |
| 4a | `T/runtime/planning.ts`, `T/context/planning.ts`, `T/runtime/codex/entry.ts` | Check file authority in both checkouts. Only tests inject the planning dependency |
| 4b | `T/runtime/codex/{personas,review-commit,pickup,pickup-state}.ts`, `skills/spec/native-review.md` | Separate review from handoff. Tests supply the review transport |
| 6 | `T/tests/{workflow-parity,runtime-boundaries}.test.ts` | Compare live inventories with the matrix and check imports in the existing CI suite |

## Introduced by this spec

| File | Role | Phase |
|---|---|---|
| `T/runtime/codex/desktop-caller.ts` | Verify the macOS Desktop command's app server and open thread file against the exact project and native thread. | phase 6 |
| `T/runtime/codex/verify-session.ts` | Validate discovery coverage and the relationship between the original project and an explicit isolated execution clone. | phase 6 |
| `T/crew/{machine-index,machine-participants,machine-accounting}.ts` | Enroll common directories, verify participant files and match jobs to reservations | phase 3ga |
| `T/crew/{background-admission,background-capacity}.ts`, `T/runtime/codex/crew-confirmation.ts` | Reserve before legacy placement and keep changing foreign work outside the original approval | phase 3ga |
| `T/runtime/codex/{joined-crew,joined-controller,joined-selection,crew-controller-record}.ts` | Bind the private command and alias to a registered controller, eligible lane, owned worker and status | phase 3g |
| `T/runtime/sessions.ts` | Plain source/session/coverage values; shared status/name type exports | phase 1 |
| `T/runtime/claude/sessions.ts` | Pure opt-in mapping of the unchanged Claude reader result | phase 1 |
| `T/runtime/capabilities.ts` | Observed/unverified/unsupported/unavailable outcomes; managed features stay unverified | phase 1 |
| `T/runtime/codex/probe.ts` | Explicit bounded read-only version/endpoint/identity proof; sanitized agent report | phase 1 |
| `T/runtime/codex/transport.ts` | Read-only facade preserving write-method refusal | phase 1 |
| `T/runtime/codex/probe-rpc.ts` | Shared bounded Unix WebSocket probe transport, explicit experimental opt-in and native event observation; no production control wiring | phase 1 |
| `T/tests/fixtures/codex-lifecycle/` | Actual owned lifecycle observations and hashed finite process fixture; no native writes in default tests | phase 1 |
| `T/tests/fixtures/codex-install/` | Actual isolated install/catalog/untrusted-hook/cache-eviction observations; active model and native resume remain unproved | phase 1 |
| `T/tests/fixtures/codex-resource-execution/`, `T/tests/runtime-codex-resource-execution.test.ts` | Actual native old-path shell failure across update, fresh candidate success, hashed historical script and explicit authentication/model limits | phase 1 |
| `T/runtime/codex/scan.ts`, `decode.ts` | Paginated current-source scan and conservative native response decoding | phase 1 |
| `T/tests/fixtures/runtime-2.51.0/` | Actual historical claim/occupancy/prune modules, reversible import relocation and hashes | phase 1 |
| `T/runtime/identity.ts`, `resolve-identity.ts` | Shared source/session equality and keys; explicit initiating identity with configured-source/conflict refusals; opt-in pending command integration | phase 2 |
| `T/runtime/is-session-descendant.ts`, `runtime/sessions.ts`, `runtime/codex/decode.ts` | Native parentage retained as qualified refs; pure observed descendant traversal for recon occupation exemption, without claim activation | phase 2 |
| `T/runtime/read-sessions.ts` | Async injected source composition, read once per source, bound coverage checks and healthy-source retention | phase 2 |
| `T/runtime/codex/sessions.ts` | Source-bound injected connect/scan/close reader reusing the existing paginated scanner | phase 2 |
| `T/tests/runtime-identity.test.ts`, `runtime-read-sessions.test.ts`, `runtime-session-readers.test.ts` | Identity collisions/conflicts, per-source failures and attribution, fixture-only host reader lifecycle | phase 2 |
| `T/context/references.ts`, `select-phase.ts` | Loaded optional spec references and pure execute phase selection; renderers perform no file reads | phase 2 |
| `T/trees/place-system.ts` | Legacy Claude system adapter for narrow PlacementDeps; loading, addition/setup and dirty checks stay outside placement policy | phase 2 |
| `T/claims/snapshot-held.ts` | Pure qualified claim-to-held-phase policy; exact-source unknown coverage remains held | phase 2 |
| `T/commands/runtime-context.ts` | Opt-in read-only shared context composition: explicit identity/configured readers and one claim/inference input; no default CLI/native config wiring | phase 2 |
| `T/claims/document.ts`, `T/claims/read-documents.ts` | Read-only schema-1/explicitly bound legacy claim documents; raw unknown-field retention, conservative directory/record failures; no writer activation | phase 2 |
| `T/commands/stored-runtime-context.ts` | Configured context backed by common claims storage; same rows feed inference/held phases and an optional read-only caller check (pilot refuses stored claims) | phase 2 |
| `T/tests/claims-document.test.ts`, `claims-read-documents.test.ts`, `context-stored-runtime.test.ts` | Decoder, filesystem refusal/byte preservation and opt-in dispatcher integration using disposable Git/worktree/source fixtures | phase 2 |
| `T/tests/context-runtime.test.ts`, `claims-snapshot-held.test.ts`, `context-async.test.ts`, `context-rendering.test.ts`, `trees-placement-ports.test.ts` | Fixture evidence for qualified phase picking, read-once snapshots, pure rendering and narrow placement ports | phase 2 |
| `T/runtime/{resume-choice,pickup-offer}.ts` | Interpret a single phase choice and bind the private offer and selection to the original session turn | phase 2q |
| `T/runtime/codex/{active-turn,active-observation,native-step}.ts` | Decode adjacent turns, verify the host observation and bind the native step. Numbered routes share the original evidence format. | phase 2q |
| `T/runtime/workflow-capabilities.ts`, `skills/spec/capabilities.md` | One pilot command/sub-action policy and canonical automatic mode limits; no Claude default restriction | phase 2 |
| `T/codex.ts`, `runtime/codex/entry.ts`, `skills/spec/native-entry.md` | Source-packaged explicit request/candidate/identity/cwd bootstrap to existing stored context; one native snapshot, local restricted reporting | phase 2 |
| `T/runtime/codex/candidate.ts`, `runtime/pilot-workspace.ts` | Actual asset content fingerprint without installed Git; read-only common-directory/exclusive-checkout checks, not full isolation acceptance | phase 2 |
| `T/tests/{workflow-capabilities,pilot-workspace,codex-entry,codex-candidate,codex-packaged-entry}.test.ts` | Guard/refusal tests and copied-package CLI execution through a disposable daemon fixture; no live install or model acceptance | phase 2 |
| `T/commands/doctor-file.ts`, `T/tests/doctor-file.test.ts` | Agent-operated per-file doctor uses existing checker; missing/outside/symlink-outside refusal and invalid-edit correction | phase 2 |
| `skills/spec/installed-local-cycle.md` | Packaged agent-operated two-session installed acceptance driver; no installer/launch framework or inferred native pass | phase 2 |
| `T/questions/decision.ts`, `T/tests/question-recovery.ts` | Shared natural decision checks and registered interruption, competition and uncertain delivery cases | phase 2u |
| `T/plan/instruction.ts`, `T/runtime/codex/{board-invocation,board-end,board-outstanding,plan-apply,plan-attempt}.ts` | Phase 2v binds scoped plan edits, join and creation to one request and verifies temporary registration cleanup. |
| `T/commands/observe.ts`, `T/tests/{scoped-board,record-readers.git.test}.ts` | Phase 2v checks named local status separately from the portfolio. See [caller evidence](research/phase-2v/2026-12-13-board-results.md). |
| `T/plan/planning-intent.ts`, `T/runtime/codex/{planning-presentation,planning-revision}.ts` | Match contextual decisions, retain proposal evidence and correct a local brief without replacing its source. | phase 4l |

## Existing files touched

| File | Why we care | Ledger |
|---|---|---|
| `T/runtime/codex/{ordinary-crew,native-crew,probe,entry}.ts`, `T/crew/{overseer,machine-participants}.ts` | Distinguish an active Desktop controller from an absent daemon row and an empty historical run from a live assignment. | [Independent execution](ledger/gotcha-independent-execution.md) |
| `T/crew/{managed-run-capacity,reservations}.ts`, `T/runtime/codex/{crew-registry,crew-status,crew-worker-host}.ts` | Shared admission, installed authority and read-only status | [Machine membership](ledger/gotcha-machine-membership.md) |
| `T/codex.ts`, `T/runtime/codex/{entry,paired-session,crew-worker,crew-worker-read}.ts`, `T/crew/{run-state,managed-world-offers}.ts` | Real command, writer, approval and recovery with held shipping | [Controller registration](ledger/gotcha-joined-controller.md) |
| `T/sessions/live.ts` | Re-exports shared status/name types; reader behavior stays unchanged | `ledger/decision-runtime-boundaries.md` |
| `tsconfig.json`, `.github/workflows/plugin-metadata.yml` | Bun-only type environment and locally verified Bun 1.4.4 CI runtime | `ledger/gotcha-bun-docs-exceed-installed-api.md` |
| `T/runtime/claude/sessions.ts`, `runtime/sessions.ts` | Injected Claude reader wraps unchanged normalization; narrow Claude/Codex source types | `ledger/decision-runtime-boundaries.md` |
| `T/runtime/codex/scan.ts`, `decode.ts` | Codex source type prevents a Claude label at the native boundary | `ledger/decision-runtime-boundaries.md` |
| `T/runtime/codex/{native-pickup,phase-pickup,managed-entry-claim,managed-target-native}.ts` | Revalidate the suggestion and claim only the chosen phase through the guarded reader | [Pickup lock](ledger/gotcha-pickup-claim-lock.md) |
| `T/commands/context.ts`, `context/packs.ts` | Async ContextDeps boundary and pure pack rendering; default system path remains Claude-only | `ledger/decision-runtime-boundaries.md` |
| `T/spec.ts`, `skills/spec/{SKILL,execute,handoff,update}.md` | Context override plus pre-dispatch pilot guards and shared automatic-action contract; raw Codex executable refuses, Claude checks writer protection | `ledger/decision-runtime-boundaries.md` |
| `.codex-plugin/plugin.json`, `T/runtime/capabilities.ts` | Explicit relative skills packaging; native-installation evidence replaces obsolete updater/retention capability wording | `ledger/decision-source-based-immutable-releases.md` |
| `T/trees/place.ts`, `commands/trees.ts`, `commands/launch.ts`, `commands/crew/{launch,tick}.ts` | Request + narrow PlacementDeps; legacy PlaceDeps type retained for prune/historical fixture compatibility | `ledger/decision-runtime-boundaries.md` |
| `T/commands/{doctor,phase,context,runtime-context}.ts`, `T/context/packs.ts` | Explicit per-file doctor dispatch and declared-workflow lesson/park feedback; default Claude behavior preserved | `ledger/decision-runtime-boundaries.md` |
| `T/runtime/codex/{question-request,question-selector,board-decision,board-invocation,paired-questions,coordination-request}.ts`, `T/runtime/claude/active-answer.ts`, `T/commands/managed-questions.ts`, `T/crew/managed-worker-question.ts` | Original request, verified reply, conditional write and attributed gate recovery | [Opening reply](ledger/gotcha-opening-reply.md) |
| `T/runtime/codex/{author-review,planning-publication,review-entry-native}.ts` | Verify one selected invitation during active delivery and idle review. | [Planning offer](ledger/gotcha-planning-offer.md) |

## Follow-up checks after 2.75.0

| Phase | Files | Checks |
|---|---|---|
| 2d | `T/trees/{prune,prune-rules,prune-guard}.ts`, `T/runtime/legacy-writer.ts` | Retain the scanned head and check claims, live sessions and current worktree identity before cleanup. See [native reentry limits](research/phase-2d/2026-12-11-native-reentry.md). |
| 4a | `T/runtime/planning.ts`, `T/context/planning.ts` | Inspect the working files, index, committed plan and advertised origin. Require both committed research lenses after prep. |
| 4b | `T/runtime/codex/review-commit.ts`, `skills/spec/native-review.md` | Limit the review commit and preserve evidence. The public entry has no review transport. |
| 2e | `T/record/{intent-actor,overlay,outbox,read,view,write}.ts`, `T/plan/{intents,read-plans,pr-sync,record-writer}.ts`, `T/sessions/{facts,stamp}.ts` | Check actor, versions and record authority. Keep unknown work pending and preserve raw fields. |

## Installed coordination and recovery

- 2d uses `T/runtime/codex/{native-rebind,completed-handoff,completed-files}.ts` and `T/runtime/{writer-drained,handoff-history}.ts` for the writer transition and receipt archive. Deleted in `fast-spec-operations` phase 5.
- 2e uses `T/runtime/codex/{board-invocation,paired-plan,paired-session}.ts` for board previews, changes and session state.
- 2f uses `T/runtime/codex/{managed-request,managed-invocation,native-pickup,native-update}.ts` and `T/runtime/claude/{paired-confirm,paired-handoff,active-handoff-joined}.ts`. See [the installed trials](research/phase-2f/2026-12-12-joined-pickup.md) for the tested boundaries.

### 3m private PR close-out

Under `T/`, `runtime/codex/joined-selection.ts` follows the enrolled babysitter even after its open candidate disappears. `joined-pr.ts` compares the stored document, observed list, PR detail and original base policy. `crew/pr-progress.ts`, `crew/held-pr-close-out.ts` and `launch/interactive-merge.ts` check current gates, approval and Git evidence. `runtime/codex/joined-pr-follow.ts` binds the attempt to the qualified send and hands verified close-out to worker control and `joined-close.ts`. The recording boundary is private. See [evidence and limits](research/phase-3m/2026-12-13-pr-results.md).

### Selected launches in 3p

The private Codex interactive controller routes execute and Next sessions requests through `T/launch/interactive-request.ts`. See `selected-menu.ts` for display and actor binding, `selected-choice.ts` for reply syntax, `selected-launch.ts` for per-row routing and `selected-attempt.ts` for recovery. `recorded-port.ts` supplies the existing managed terminal and receiver adapters. `T/tests/selected-launch-cases.ts` exercises the copied controller under `crew-launch.git.test.ts`. [Evidence and installed limits](research/phase-3p/2026-12-13-launch-results.md).

### Scoped record edits in 2w

The private `T/runtime/codex/coordination-request.ts` dispatches fields, card edits and record sync via `record-request.ts`. PR status keeps its own reader guard. Follow `field-request.ts` through `board-publication.ts` and `board-end.ts`, or `card-source-request.ts` through `paired-cards.ts`. For interrupted sends see `record-sync.ts`, `paired-export.ts` and `T/record/verified-push.ts`. The [caller evidence](research/phase-2w/2026-12-13-record-results.md) identifies the installed gaps and tests.

## 2r · Ordinary progress

Under `skills/spec/tools/`, `runtime/codex/coordination-request.ts` routes update, phase tick and recovery. `native-update.ts` binds the current request or the active pickup. `native-execute-entry.ts` shares the work-turn check with `hooks/managed-feedback.ts`. File edits use `file-progress.ts`. `runtime/task-progress.ts` compares pickup and the exact attributed transition for `runtime/codex/{joined-update,tick-recovery}.ts` and `runtime/claude/paired-progress.ts`. `paired-board-recovery.ts` keeps the receipt until readback under the lease. See `tests/record-tick.git.test.ts`, `tests/authorized-progress-git.ts` and the [replay constraint](ledger/gotcha-progress-replay.md). The crew reservation path belongs to 3gc.

## 6 · Local parity enforcement

Under `skills/spec/tools/`, `codex.ts` checks `runtime/codex/candidate.ts` before discovery. The copied entry in `tests/codex-recovery-assets.test.ts` removes and restores support files and changes discovery paths. `tests/{workflow-parity,confirmation-parity}.test.ts` read the [inventory](workflow-parity.md) through `tests/parity-table.ts`. Follow the registered Git callbacks and [caller proof](research/phase-6/2026-12-13-parity-results.md) for effects. `tests/board-command-fixture.ts` records distinct captures and reply reads. `tests/question-history.ts` withholds absent replies. `tests/runtime-boundaries.test.ts` checks shared policy imports and native references.

### 6 · Named crew continuation

Follow the [ordinary command trace](research/phase-6/2026-12-13-installed-crew-results.md) from native-entry.md through codex.ts and runtime/codex/{entry,joined-crew,joined-work,joined-worker-lane}.ts. commands/worker-step.ts keeps the phase and registration together. board/crew-inputs.ts includes a newly placed lane. crew/local-origin.ts checks the private Git service. The same managed-lane publisher and release checks apply before worker-publication.ts and worker-cleanup.ts attest close. See tests/crew-joined-lane-git.ts and the packaged refusal in tests/codex-crew-entry.test.ts.

### 6 · Installed assembly

Trace the [installed result](research/phase-6/2026-12-13-installed-one-spec.md) under `skills/spec/tools/`. In `runtime/codex/`, `installed-machine.ts` and `exclusive-project.ts` verify participation. `joined-crew.ts` retains the launch connection for `worker-live.ts`. `worker-group-command.ts` supplies the invocation. `joined-work.ts` uses `worker-context.ts` and `T/context/in-flight.ts` to deliver effective notes and prior files.

`worker-group-proof.ts` and `worker-group-coverage.ts` bind commands, reviews and the stamped handoff. `workspaces/worker-roster.ts` checks loaded helpers. `worker-archive.ts` verifies archive readback before refill. `joined-finish.ts` verifies final retirement. Compare the [isolated CLI case](research/phase-6/2026-12-13-crew-groups-results.md) in `tests/crew-packaged-cycle.ts`.
