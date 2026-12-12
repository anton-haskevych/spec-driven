# Code map

Baseline at the replan is main `6e62167`, plugin 2.70.4. `T/` means `skills/spec/tools/`. The lower tables preserve the original implementation inventory. Recheck source before changing it.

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
| `T/runtime/workflow-capabilities.ts`, `skills/spec/capabilities.md` | One pilot command/sub-action policy and canonical automatic mode limits; no Claude default restriction | phase 2 |
| `T/codex.ts`, `runtime/codex/entry.ts`, `skills/spec/native-entry.md` | Source-packaged explicit request/candidate/identity/cwd bootstrap to existing stored context; one native snapshot, local restricted reporting | phase 2 |
| `T/runtime/codex/candidate.ts`, `runtime/pilot-workspace.ts` | Actual asset content fingerprint without installed Git; read-only common-directory/exclusive-checkout checks, not full isolation acceptance | phase 2 |
| `T/tests/{workflow-capabilities,pilot-workspace,codex-entry,codex-candidate,codex-packaged-entry}.test.ts` | Guard/refusal tests and copied-package CLI execution through a disposable daemon fixture; no live install or model acceptance | phase 2 |
| `T/commands/doctor-file.ts`, `T/tests/doctor-file.test.ts` | Agent-operated per-file doctor uses existing checker; missing/outside/symlink-outside refusal and invalid-edit correction | phase 2 |
| `skills/spec/installed-local-cycle.md` | Packaged agent-operated two-session installed acceptance driver; no installer/launch framework or inferred native pass | phase 2 |

## Existing files touched

| File | Why we care | Ledger |
|---|---|---|
| `T/sessions/live.ts` | Re-exports shared status/name types; reader behavior stays unchanged | `ledger/decision-runtime-boundaries.md` |
| `tsconfig.json`, `.github/workflows/plugin-metadata.yml` | Bun-only type environment and locally verified Bun 1.4.4 CI runtime | `ledger/gotcha-bun-docs-exceed-installed-api.md` |
| `T/runtime/claude/sessions.ts`, `runtime/sessions.ts` | Injected Claude reader wraps unchanged normalization; narrow Claude/Codex source types | `ledger/decision-runtime-boundaries.md` |
| `T/runtime/codex/scan.ts`, `decode.ts` | Codex source type prevents a Claude label at the native boundary | `ledger/decision-runtime-boundaries.md` |
| `T/commands/context.ts`, `context/packs.ts` | Async ContextDeps boundary and pure pack rendering; default system path remains Claude-only | `ledger/decision-runtime-boundaries.md` |
| `T/spec.ts`, `skills/spec/{SKILL,execute,handoff,update}.md` | Context override plus pre-dispatch pilot guards and shared automatic-action contract; raw Codex executable refuses, Claude checks writer protection | `ledger/decision-runtime-boundaries.md` |
| `.codex-plugin/plugin.json`, `T/runtime/capabilities.ts` | Explicit relative skills packaging; native-installation evidence replaces obsolete updater/retention capability wording | `ledger/decision-source-based-immutable-releases.md` |
| `T/trees/place.ts`, `commands/trees.ts`, `commands/launch.ts`, `commands/crew/{launch,tick}.ts` | Request + narrow PlacementDeps; legacy PlaceDeps type retained for prune/historical fixture compatibility | `ledger/decision-runtime-boundaries.md` |
| `T/commands/{doctor,phase,context,runtime-context}.ts`, `T/context/packs.ts` | Explicit per-file doctor dispatch and declared-workflow lesson/park feedback; default Claude behavior preserved | `ledger/decision-runtime-boundaries.md` |

## Follow-up checks after 2.75.0

| Phase | Files | Checks |
|---|---|---|
| 2d | `T/trees/{prune,prune-rules,prune-guard}.ts`, `T/runtime/legacy-writer.ts` | Retain the scanned head and check claims, live sessions and current worktree identity before cleanup. See [native reentry limits](research/phase-2d/2026-12-11-native-reentry.md). |
| 4a | `T/runtime/planning.ts`, `T/context/planning.ts` | Inspect the working files, index, committed plan and advertised origin. Require both committed research lenses after prep. |
| 4b | `T/runtime/codex/review-commit.ts`, `skills/spec/native-review.md` | Limit the review commit and preserve evidence. The public entry has no review transport. |
| 2e | `T/record/{intent-actor,overlay,outbox,read,view,write}.ts`, `T/plan/{intents,read-plans,pr-sync,record-writer}.ts`, `T/sessions/{facts,stamp}.ts` | Check actor, versions and record authority. Keep unknown work pending and preserve raw fields. |

## Installed coordination and recovery

- 2d uses `T/runtime/codex/{native-rebind,completed-handoff,completed-files}.ts` and `T/runtime/{writer-drained,handoff-history}.ts` for the writer transition and receipt archive.
- 2e uses `T/runtime/codex/{board-invocation,paired-plan,paired-session}.ts` for board previews, changes and session state.
- 2f uses `T/runtime/codex/{managed-request,managed-invocation,native-pickup,native-update}.ts` and `T/runtime/claude/{paired-confirm,paired-handoff,active-handoff-joined}.ts`. See [the installed trials](research/phase-2f/2026-12-12-joined-pickup.md) for the tested boundaries.
