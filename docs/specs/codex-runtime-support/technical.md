# Technical contracts

> **Partly retired, December 22, 2026.** These parts describe deleted code and bind nothing: the local pilot, every section titled *private* (2m to 2w, 4g, 4i, 4j), *Phase 3m*, *Selected interactive launches in 3p* and *Earlier private implementation*. The [code map](code-map.md) lists what replaced them.

Historical starting facts: `research/2026-11-08-runtime-seams.md` and `research/2026-11-08-codex-capabilities.md`. Current foundations are in `code-map.md`; native observations remain bounded historical evidence. Reuse implemented contracts instead of rebuilding them to match illustrative targets.

## Entry and permissions

### Ordinary review and continuation

For phase-only execution, resolve the spec before placement. Carry the selected name and phase across checkouts. Scope handoff release to that phase when one was selected. See [selection across placement](ledger/gotcha-ordinary-selection.md).

After syncing the default branch, the reviewer reads the current plan with `context review`. On the board, the task ID identifies the item and the reviewed phase and wording constrain edits and drops. The agent passes the original wording with `--if-text`. Reapplying an accepted edit leaves the task unchanged. A competing edit or move requires fresh review. The same condition travels with a queued change.

Question actions check the selected phase and local claim after resolving a phase or question ID. During pickup, show pending spec paths separately from the shared plan. Use the named spec's claimed worktrees and any checkout hidden by the newer cached plan. Cached Git refs do not establish live publication. A release that cannot verify origin retains the local claim until a fresh read reconciles it. A project without an origin still releases locally.

### Shared entry

**Ordinary use after 2.90.0.** Resolve the requested command before enforcing crew membership. Bind the installed host and original session to the appropriate shared handler. A planning request has no worker powers. Preserve the writer lease and recheck ownership at the effect. Prevent one host from impersonating the other, including the source app recorded on a card.

For a fresh project with an origin, default to its own board with docs on the default branch. Keep explicit settings and existing plans stable as files appear. Without an origin, retain useful local work and report the actual publication limit. For a joined spec, use the board for structured state and keep prose in the project. Never create a competing plan on an uncertain read. The expected change from a published prep stub to a revised guide must be distinguishable from another author's edit.

The isolated contracts below describe earlier pilots. Keep their restrictions scoped to those pilots. Do not impose a special clone, local transport, isolated catalog or literal reply format on ordinary users.

Use `runtime/codex/entry.ts`, `resolveIdentity`, `createStoredRuntimeContextCommand`, `runtimeContextPack`, `readSessionSnapshot` and the shared dispatcher. Keep all checks at the operation boundary, including automatic steps, retries and generated follow-up advice. No unverified command may fall through to Claude factories.

| Scope | Evidence required | Allowed effects |
|---|---|---|
| Local pilot (2a) | Installed asset revision, explicit target, observed initiating thread, full configured coverage, exclusive checkout with a different Git common directory | Named local work, explicit checks and local commits |
| Project observation (2b) | Validated installed entry, project, source and readable state. Label incomplete coverage | Read status, list, context and board. No shared changes, registration or allocation |
| Existing local specs (4, 4c, 4d) | Pilot isolation and a verified file-backed plan | Named execution and handoff, then trusted edit feedback and fresh pickup as accepted |
| Shared operations (2c–2w) | Qualified identity (2c), compatible writers and coordinated ownership (2d), board authority (O), verified handoff (P) | Enable each operation only with its own proof. Shared execution requires the applicable O and P checks |
| Planning and review (I, J) | Local isolation or verified shared authority from P, with independent review identity | Bind each new mode separately. Only managed work may publish with existing approvals |
| Automation (3–3p) | Verified placement and launch for interactive work. Persisted turn ownership and recovery for unattended work | Normal launch and routing precede worker control and crew scheduling |

### Current-host compatibility

**Desktop discovery in 2.92.0.** For an ordinary crew controller or direct isolated execute, a complete daemon scan may omit the caller. On macOS, verify the calling Desktop process holds the matching thread file open for writing and check the native root, identity and project against the thread metadata. Keep worker discovery and control on their assigned source. An absent Codex overseer still holds its run.

For isolated execute, the calling chat can be in the exclusive clone or its explicitly named original project. In the latter case, verify the original checkout's HEAD is an ancestor of the clone tip, retain the distinct Git directory and occupancy checks, and use explicit edit checks in the clone. See [release evidence and limits](research/phase-6/2026-12-14-release-2.92.0.md).

Discover the actual loaded root and revision, configured daemon and native identity without a user-maintained path. Check response shape, bounded pagination, source identity, current ID/cwd and parentage. Treat versions as recorded evidence. A version change triggers revalidation of affected capabilities. Refuse unknown semantics, malformed responses and incomplete evidence for any action that requires them. Discovery alone cannot activate hooks, shared writes or worker control.

The pilot reports CLI and app-server versions, Unix socket, page count and loaded count on its Discovery line. Require the normal home during initialization. An explicit null cursor ends enumeration. Duplicate IDs, repeated cursors and late results fail coverage. Verify the native spawn parent against parentThreadId before following qualified edges, even when a child also has forkedFromId.

Read local plans for the pilot, including named readiness and phase operations. Keep cached joined context readable and reject shared changes before dispatch. Verify the unfiltered worktree list and exact target before and after native observation. A local result makes no statement about remote occupancy.

Resolve the checkout and competing paths canonically. Exempt only observed native recon descendants. Independent sessions and forks still compete. A separate clone isolates local state but can share origin. Refuse remote mirrors, board writes, placement, prune and publication in the pilot. Use explicit recall, per-file validation and doctor until 4c proves automatic feedback.

Use `skills/spec/installed-local-cycle.md` for 2a and extend it for 4d. A shell fixture cannot show which skill a model used. Require actual installed sessions and fresh confirmed pickup. In 4d, limit the fresh launch to the same exclusive checkout with no competing writer. Keep execution recon, preflight and the code council in 4d. Reuse the transition in 4b for fresh independent review and the full isolated cycle, and in 3 for managed placement and the thin `spec` command. Phase 3a adds selection, explicit override and next-session routing.

### Board and project data

- **2b** separates observation from reconciliation. `board/load.ts` projects sightings in `observedPrDocs`. Only the legacy display supplies the `syncPrDocs` callback that can invoke `writeRecord`. Use pure display results without a write port for observation. Read current plans, file states, pending overlays and fresh PR observations without publishing, draining the outbox, upgrading layouts, registering a session or modifying the checkout. Local fetch caches are distinct from shared state. Keep normal Claude synchronization intact.
- Read local and remote claims once per command. Validate the remote holder, namespace, target and current origin ref name, SHA and message together. Retain original documents separately from visible claims and session attribution. Compute attribution against the full candidate set before filters. Remote display targets convey no local authority.
- **2c** uses `sessionKey` and `sameSession` at every join, including session documents and owner views. **2d** binds claim mutation, placement, release and cleanup to current evidence under coordination. Respect legacy readers as described below.
- **2e with 2g–2i and 2p** uses `readPlansAt`, `phaseWriterFor`, session stamps, `writeRecord` and existing outbox validation. Preserve file-backed specs and joined layouts, version checks, operation-specific offline behavior, origin conflict handling and idempotent retries. Do not treat unavailable or newer data as permission to create a competing file plan.
- **2f with 2j–2o** integrates registration, progress and publication for existing specs. Planning and review phases reuse those operations for planning and review. Verify branch, worktree, PR group, outstanding edits, commits, remote state, handoff and claims using the existing close checks. An interrupted send must remain visible to the next host. Re-read before release or cleanup.

### Request and run authority

Apply [CP1](ledger/decision-confirmation-parity.md) to both hosts. The adapter supplies verified native request, actor, turn, revision, current state and any real decision. Shared policy decides whether to proceed, ask for a material choice or hold for reconciliation. Reuse current run, claim, reservation and attempt records. Add no confirmation service, setting or user-facing proof token.

Bind the original request to the project, initiating actor, permitted effects, destination and constraints. For a crew also verify the enrolled controller, runner, generation and named or board scope. While that run remains authorized, eligible actions do not require a fresh user turn. Persist a distinct reservation and dispatch identity for each target and attempt. A run record by itself grants no authority. A verified restart continues the same authorized run without resetting a pause, deadline or restriction. Explicit resume of a stood-down run honors outstanding decisions and restores previously stopped work first. Changed scope, competing ownership, revoked authority or an ended run cannot silently become a new mandate.

For an explicit update or the assigned worker's own evidenced progress, validate the active turn, task, actor and version before writing. Do not require a completed prior turn. Bind natural answers to the actual outstanding proposal, selector and revision. Keep Stage A, brief, design, review and human-only decisions. An unrelated message, stale menu, timer or helper-generated answer cannot satisfy them.

### Phase 2q private pickup

The active native turn selects direct execute. Resume returns Stage A before loading the working pack. The offer digest stays in the Git common directory, scoped to the session and original turn. Only an adjacent clear reply can select work. An unbound suggestion may change to one eligible phase in the same spec and checkout. Bind the choice before the claim and carry the selected phase through entry, feedback and readback. Keep sync, controller approval and reserved destinations independent. See [caller proof and limits](research/phase-2q/2026-12-13-pickup-results.md).

### Phase 4j private idea requests

The isolated author sends a single idea payload without a question or reply stage. Earlier preview payloads cannot commit. For explicit prep, select the saved idea and supply the brief in one active turn. Check the source and candidate against both checkouts, the original request and author. Keep the brief decision bound privately. Research, creation and review remain separate.

For a registered execution writer the private coordination entry accepts an idea add with title, verbatim quote and idea commitment. The writer supplies actor, turn and time. A new card has no owner or coverage. Reconcile the exact child after a lost acknowledgement. A saved card draft reads the named open, uncovered idea and original words at the selected board tip. It cannot change coverage or authorize a plan. See [the recovery note](ledger/gotcha-idea-attempt.md).

### Phase 2p private PR status

The [2p result](research/phase-2p/2026-12-12-application-results.md) used a separate sync reply. Under 2w an explicit scoped sync suffices when authorized. Pin actor, checkout, linked PR, head, base, status and board tip. Recheck lease and queue after the final observation. Change only the requested status. Keep page, export preview and observation passive. Preserve unavailable or pending work.

### Phase 2m private publication

The [earlier path](research/phase-2m/2026-12-12-publication-results.md) asked separately about notes and publication. Under 3gc and 2s one scoped assignment or handoff covers supported progress, note, commit, policy-authorized publication and eventual release. Each step still requires its own evidence. A file note needs its commit. Verify the queued actor, exact board commit and protected receipt before clearing a joined entry.

Pin commits, branch, symbolic default, docs policy, note, board and claim. Save intent and prepared docs SHA before sending. Recheck all original tips and authority after proven rejection. Uncertain delivery permits readback only. A verified send retains the claim until close checks pass. Local pilot authority ends locally.

### Phase 2n private lane publication

The [earlier lane path](research/phase-2n/2026-12-12-lane-results.md) separated preparation and send replies. Under 2t verify the pinned origin, actor, registered lane, mirrored claim, generated authors, trusted playbook commands, ordered results, tested tree and destination without repeating permission. Hold unbound commands before discovery. Rebuild and rerun gates on a proved lease rejection against the same destination.

Save the [attempt](ledger/gotcha-lane-attempt.md) under the workspace lease. Only changed refs carry Git leases. Recheck the symbolic default, board, claim and other refs around the atomic send. Verify exact landing before release. Preserve unresolved conflicts and human gates.

### Phase 2o private release

Replace the [historical release reply](research/phase-2o/2026-12-12-release-results.md) with verified scope and independent close evidence. Under the workspace lease require the shared close verdict, exact checkout, writer, clean tree, quiet queue, occupant coverage, destination refs and original mirrored claim. A lane also needs completed work and verified ancestry on the spec branch.

With an active registration, lease the claim deletion and [prepared board child](ledger/gotcha-release-child.md) in one atomic update. Verify remote readback before removing the unchanged local mirror under lock. Reconcile an interrupted release against its original attempt. Preserve reservations until verified shutdown and archive.

### Phase 4g private planning publication

The [earlier file path](research/phase-4g/2026-12-12-publication-results.md) required invitation, publication reply and renewed invitation. Under 4l retain the brief and design decisions, same-session creation, approved snapshot, exact generated docs child, author, scope and destination. Offer fresh review once and route only when selected. A local invitation grants no shared effect.

For joined plans preserve the proposal, writer, versioned batch and temporary registration. On recovery verify the original request, attempted tips, parents and every intended blob. Finish only proven remaining registration or stub work. Bind a new plan to its version-one batch. Keep accompanying prose separate. A later recovery turn locates evidence only and must verify the original author, plan, attempted tips, parents and blobs before finishing outstanding work. Refuse changed records, uncertain sends and competing file plans.

### Phase 4i private findings delivery

The [historical findings-only route](research/phase-4i/2026-12-12-delivery-results.md) bound separate approval turns. Under 4k preserve distinct author and reviewer, original plan, reserved route, panel checkpoints, genuine fork decisions and immutable findings. Include agreed scoped edits and ledger changes in the authorized review result. Recheck both histories, joined version where applicable, pending work, claims, docs policy and destination before delivery. Preserve existing file versus joined restrictions.

Record the exact attempt before sending. On interruption verify the original evidence, actor and actual destination. Readback never sends. Keep the original findings-only receipt scoped to its single file. Verify both checkouts, the idle author and the independent reviewer on recovery. A rollback cannot make a consumed attempt reusable. Keep old receipts readable and unresolved deliveries protected.

## Dependency direction

```text
commands / shared workflow policy
          ↓ injected application ports + normalized values
runtime/sessions.ts + narrow application ports
          ↑ implemented by
runtime/claude/*           runtime/codex/*
CLI, PID checks, files     supported native client + protocol decoding
          ↑ composed only in
existing command/system dependency factories
```

`claims/`, `board/`, `trees/` and crew decisions must not import the Codex client, native SDK types, WebSocket details, environment-variable resolution or Claude transcript readers. No `Codex` branch in phase-selection, ownership or completion policy. Existing `Runner`, `AsyncRunner`, `Result`, polling, command rendering and atomic state helpers remain the house mechanisms.

Adapters depend inward. Do not make `sessions/live.ts` import the combined runtime reader that imports it back. Keep the Claude parser/PID verification at the edge, exporting a normalized result through an adapter.

### Adapter acceptance rule

**Preserve the complete workflow and its long-term maintainability.** Judge changes by behavior, clear responsibilities, explicit contracts, testability and recovery when things go wrong. Cover real callers, concurrent ownership, interruption, missing evidence and compatibility. Never remove required behavior or failure handling to reduce the amount of code. Reuse the canonical implementation wherever possible and justify host-specific differences with observed runtime constraints.

One implementation owns scheduling, phase selection, board semantics, approvals, Git publication and completion. At each changed boundary ask which code another host would need. Adding a host should require native bindings, validated identity and registration, plus tests for its capabilities. If that would copy a scheduling rule or add a host-specific exception to shared policy, move the translation to the adapter during the owning phase.

| Operation | Existing contract or owner | Required evidence |
|---|---|---|
| Discover sessions | `SourceRef`, `SessionRef`, `SourceCoverage` and source-bound readers | Identify the actual source and distinguish absence from unavailable coverage. |
| Start an owned worker | Launch plan and `ManagedTickPorts` | Reuse verified launch capability. Recheck live execution capacity, atomically reserve, verify the target and retain evidence of actual dispatch separately. |
| Observe and exchange input | `WorkerObserver`, attention and decision routing | Scope messages, approvals and replies to the original run, turn and request. Refuse stale decisions. |
| Interrupt, recover and archive | `WorkerControlPort` and worker reconciliation | Retain uncertain slots. Verify owned children and terminal acknowledgement before reuse. |
| Accept a result | Existing crew check and close-out policy | Combine native completion with actual Git, handoff, queue and ownership evidence. |

Keep protocol payloads in host adapters. Resolve validated operating scope at composition time. Preserve explicit decoding of legacy Claude records. Reject unknown sources rather than accepting arbitrary runtime strings. Do not introduce a provider framework, another scheduler or a third host in this port. Test policy once with typed observations, then run equivalent contract cases against each changed adapter. Reserve live tests for behavior that depends on the actual installation, process, session or host interaction.

## Small ports and values

Existing source/session/coverage values live in `runtime/sessions.ts`; its fuller display/change-time fields remain authoritative. `SessionReader` lives in `runtime/read-sessions.ts` and is source-bound as shown below. Launch/worker ports are remaining design targets, implemented only with their consuming increment:

```typescript
type RuntimeId = "claude" | "codex";
interface SourceRef { runtime: RuntimeId; key: string }
interface SessionRef { source: SourceRef; id: string }
interface SourceCoverage {
  source: SourceRef;
  state: "complete" | "verified-absent" | "unavailable";
  reason?: string;
}
interface RuntimeSession {
  ref: SessionRef;
  cwd: string;
  status: "busy" | "idle" | "shell";
  observedAt: string;
  parent?: SessionRef;
  attention?: "approval" | "input" | "error";
}
interface SessionSnapshot {
  sessions: readonly RuntimeSession[];
  coverage: readonly SourceCoverage[];
}
interface SessionReader {
  source: SourceRef;
  read(observedAt: string): Promise<SessionSnapshot>;
}
interface NormalLaunchPlanner { plan(request: LaunchRequest): Result<NormalLaunchPlan> }
interface WorkerLauncher { launch(request: LaunchRequest): Promise<Result<WorkerHandle>> }
interface WorkerControl {
  inspect(handle: WorkerHandle): Promise<Result<WorkerObservation>>;
  interrupt(handle: WorkerHandle): Promise<Result<StopOutcome>>;
  archive(handle: WorkerHandle): Promise<Result<void>>;
}
interface CompletionReader {
  read(handle: WorkerHandle): Promise<Result<CompletionEvidence>>;
}
```

Do not force asynchronous native reads through nested `spawnSync` helper programs. Existing synchronous consumers needing live data become asynchronous at their I/O orchestration boundary; pure consumers remain synchronous. Reuse one planning snapshot per command, passed through related claim/board/tree reads. This snapshot never authorizes a later mutation: see the coordination contract below. Each consuming increment inventories and tests its propagated async signatures; never hide repeated native calls inside a getter. Phase 2 does not migrate unused board/crew consumers. A provider that can do only local sync work can still satisfy the async port.

Split interface files if they become unrelated concepts. No omnibus provider with launch, files, updates, policy and logging methods. `WorkerHandle` includes source-qualified session reference, the exact owned turn/generation, stable run/target/slot reservation key, repository/workspace, and pinned release. A normal terminal launch returns its plan/terminal acknowledgement only; it never fabricates a session or owned worker handle. Its native implementation data remains in the adapter's owned record, not in board rows.

## Runtime and identity

Resolve from an explicit validated host binding first, then verified runtime environment. Codex currently exports `CODEX_THREAD_ID`; Claude uses `CLAUDE_CODE_SESSION_ID`. `CODEX_SESSION_ID` is not an assumed interchangeable fallback. Conflicting evidence is an error, not a guessed default. Legacy API callers/tests that explicitly choose the Claude adapter preserve current behavior.

Host bootstrap records the selected release and runtime/session ID. Hook `session_id` mapping to the shell identity, parent/subagent behavior and supported environments must be proved before Phase 4c hook activation; this does not block implementing the adapter. Missing identity refuses claim ownership rather than creating a synthetic ID. One identity resolver supplies all claim, board, tree and overseer callers.

## Execution-source identity

A SourceRef identifies a configured execution environment, not merely a product name. Its stable opaque key maps to endpoint/home/auth in adapter configuration. Persist it on sessions, claims, overseers and worker handles and route coverage/control through it. Local relocation must explicitly rebind the key; never silently resolve a historical worker through the current process's default daemon. Remote payloads retain existing host/user identity and qualify the local source within that host. Native-ID equality is one shared source+ID operation used by every join, self-exclusion, mirror, takeover and release path.

Support for multiple sources is enabled only after coverage/discovery probes pass. An ambiguous or unknown source refuses managed mutation before any side effects; one healthy Codex source cannot certify a different unavailable source. A single-source installation uses the same coverage checks and requires no additional broker or service registry.

## Session coverage and normalized liveness

- Preserve normalized `cwd`, session state, display name, update time and Claude parked-session semantics. The new boundary RuntimeSession carries the qualified ref; the existing Claude LiveSession is adapter input, not a source-qualified DTO by assumption. Preserve native name/change-time information through explicit normalized fields as required by consumers. Only the Claude adapter requires PID/start-time metadata; never fabricate Codex PIDs.
- Codex `thread/loaded/list` is live discovery, with full pagination. Follow with status reads. Historic `thread/list` is useful for reconciliation, not proof that a thread is active.
- Map native `active` to busy; attention flags to awaiting approval/input; loaded `idle` to idle. Unknown native states and transport errors remain unknown. `notLoaded`, a missing row, interruption and failure never imply successful completion.
- Coverage is complete only for the supported, configured execution environments. The current session must be observed under its resolved ID before claim-taking is enabled. An alternate daemon/home, remote host or no-daemon session is supported only if the provider can cover it; otherwise the host capability check refuses managed ownership explicitly.
- Composition keeps successful source observations when another fails. Claim liveness uses that claim's exact SourceRef coverage; worktree-free/prune decisions require complete or verified-absent coverage of every participating source. Do not silently turn an absent installation into a failing required dependency, or an unavailable configured service into an empty list.
- Source participation comes from explicit runtime configuration plus persisted claims, owned launch records and active spec registrations, not executable existence alone. Unknown records for an unavailable source prevent release/prune until reconciled.

### Source participation before native calls

Resolve participating sources from explicit configuration and durable evidence before constructing effectful readers. Include claims, registrations, reservations, owned launches, outstanding jobs and other repositories sharing the same machine capacity. Treat a conflict or incomplete inventory as unavailable. Recheck coverage under the existing lease before mutation.

- Group P owns writer participation. The integrated 2j project path prepares selection before installation reads in `runtime/codex/writer-pair.ts` and `writer-host.ts`. Carry that check through 2k bootstrap, refresh and retry. Keep paired installation and restart checks for mixed projects. An unavailable required host stops the operation before any prohibited discovery.
- Reuse group S capacity checks. In 3ga (V), compose the installed inventory with the existing `validateCapacitySources` decision. Use the same source evidence for status, admission and refresh. Keep a required unavailable source distinct from a positively verified absent nonparticipant. A missing executable, cost restriction or chosen host cannot establish absence. Preserve unresolved reservations.
- For the [verified exclusive project](ledger/decision-exclusive-crew-writers.md), allow a named Codex crew on a newly provisioned private temporary project. Bind the local bare origin, common directory, initial joined tip, candidate and one declared source to the existing trial generation. Check actual registrations, jobs, claim mirrors, worktrees, loaded sessions and the active selected skill before admission. Preserve the pair requirement everywhere else. Never infer a roster, permission or restart from missing evidence.
- The controller creates its scoped floor under the workspace lease. Pin that file instance in the existing enrollment. Recheck the original binding, candidate and durable and live participants across commands. Only the owned execute assignment can enter the worker writer. During claim publication the existing store rereads under its exact target lock before updating the mirror. Preserve that check. Archive and restart must retain the original floor. A changed or missing record requires reconciliation. Machine capacity and installed acceptance remain independent.

## Storage and mixed-version compatibility

Reuse `<git-common-dir>/spec-board/` and existing exclusive/compare-and-remove primitives. Add schema-versioned codecs for claims, remote payloads, takeover references, run-file overseer identity and launched entries. New records persist runtime identity and launch ownership. Decode legacy records only under an explicit legacy Claude binding; malformed or unknown runtime versions remain unknown, never default to Claude.

`Claim` currently stores naked `sessionId` (`claims/store.ts:9–19`); `claimStatus` and takeover/release equality use it directly. Phase 2d updates every claim equality/release path and remote serialization to the same normalized session reference. Phase 3b migrates launched entries in `crew/run-state.ts` with the consumers that control them. Preserve unknown run-file sections and use existing section writers; no bulk rewrite of stored state or completed specs.

**Phase 2d supports compatible writers only.** Follow the [approved restart decision](ledger/decision-compatible-writers.md). Keep Claude-only operation unchanged until mixed use is selected.

1. Before first mixed use, verify compatible plugin versions on both hosts. Finish outstanding older jobs and restart older spec sessions once. Preserve existing claims and working trees. Record the writer contract, installation and source identities and generation in the Git common directory.
2. A current writer verifies the executing package, session, contract and generation on entry and again before effects. Refuse observed incompatibility or unresolved ownership with a restart or recovery instruction. This applies to resume and maintenance as well as initial entry. Compatible updates do not require a routine restart.
3. Obsolete clients are unsupported. Keep the frozen 2.51.0 reader tests as evidence of why a restart matters. Proving universal exclusion of historical executables across desktop, CLI and background routes is outside the activation gate. A marker alone cannot constrain an old binary.
4. Exercise ordinary supported use on the installed pair in disposable projects. Verify a single winner, displaced release, late resume during cleanup, and refusal on missing evidence. Retain source, version and executable evidence for each tested path. Document untested routes.
5. Refuse downgrade while qualified claims, pending incompatible changes, live workers or unknown operations remain. Verify clean rollback and compatible recovery without losing reservations. No fabricated identities or bulk rewrites.

Include equal native-ID fixtures across different runtimes AND different sources of the same runtime, including board attribution, self-exclusion, remote mirrors, parked sessions and crew control.

Board JSON fields that gain runtime or source-health information require an explicit schema-version decision and compatibility fixtures. Do not bump versions merely for internal refactoring or change the text lanes' existing meaning.

## Shared worker admission

3ga owns the common admission operation. Use a durable machine-local index of canonical Git common directories and participating sources. Each repository's existing reservations remain authoritative for its workers. Reuse `reserveOnMachine`, `workerAuthority` and `reserveWorker`. Route manual, tick and relaunch execution through this boundary. A cached display count never authorizes launch.

1. Before enabling mixed admission, reconcile existing worker records and legacy jobs or verify that earlier launchers have drained and cannot bypass the shared operation. A lost or incomplete index is a recovery condition. Never initialize capacity as empty from a missing file alone.
2. Acquire the shared machine lock before the target workspace lease. Enroll durably before the first reservation. A crash between those writes leaves an empty participant. Validate inventory independently, deduplicate by exact source and ownership, and recheck both leases at the reservation write. Persist the starting record before placement or dispatch. Release the machine lock before waiting for native work.
3. Use canonical ordering. Separate mutable membership revision from stable worker identity. Refresh capacity when membership changes without invalidating unrelated live handles. Continue validating original run generations, claims and source identities. Retire a repository only after verified drain. Hold on ambiguous launch, a missing participant or unresolved legacy activity. Reuse the same source evidence across status and admission.
4. Reconcile one launch key and exact turn after a crash. Count a starting or uncertain worker once. Only proven non-start or verified close-out frees its slot.

## Decisions and attention

3gb owns [the intervention policy](ledger/decision-blocker-isolation.md). Share the decision logic between hosts. Give the policy the exact outstanding decision, current authority and clock as inputs. Return an immediate decision, a deadline for that question or a scoped hold. The scheduler must never sleep for the deadline. On each wake, recheck the current record before committing one decision. Use a conditional write to prevent two controllers acting on the same proposal.

Keep native approval or input separate from spec questions. Route a current prompt to its owning session and preserve host permission rules. Check source, owned turn, connection generation, request ID, method, item and proposal identity before routing a specific request. If only attention is known, notify once and point to the verified native session when possible. Never reuse a stale reply. A missing route holds that worker while the queue continues. Keep board questions and existing approval gates authoritative.

Use existing phase split, move, park and unpark operations where supported. Preserve phase and task IDs, answered evidence, release gates and all direct and downstream dependencies. Revalidate after each plan change. If the target cannot be isolated safely, keep it parked and advance other eligible work. Claims and slots are released only through the existing close-out path.

The [private W implementation](research/phase-3gb/2026-12-12-decisions-results.md) processes verified observations after independent starts. Require verified launch readback first. Status, wait, receipt-only delivery and an absent decision adapter cannot write an answer. The trusted boundary supplies fresh writer authority for the exact run and tip, decision authority for a registered preview, a clock, receipt lookup and notification. The run's conditional delivery receipts live beside the controller confirmations as `spec-board/crew-decision-<key>.json`. The machine census keeps the crew directory reserved for worker state. A successful delivery fixes the deadline. Ambiguity permits readback only. A changed binding, withdrawal or clock rollback holds the choice. Answers use the board's versioned question plan, the observed tip and a final authority check, without offline replay. An overseer answer identifies the controller separately from a human reply.

### Private question delivery in 2u

The registered Codex writer checks the full ask or park message including the text and optional `--recommend` value. It consumes the opening turn once, delivers through the managed question writer and verifies the landed question before returning the actual decision prompt. A lost acknowledgement requires reconciliation against the board. The original turn cannot send again.

The immediate reply must follow that opening. After interruption an explicit answer or unpark can select the current question by phase or ordinary ID with an optional reviewed version. Check the stored proposal, actor, original message, final question, adjacent user input and current native state before consuming the decision. Keep digests private. The Claude answer adapter retains its separate transcript and authority checks and still refuses gates. See [2u evidence](research/phase-2u/2026-12-12-questions-results.md).

An ordinary decision preserves the person's one-line text. A gate requires explicit human approval. Managed gate answers carry the original question blob in `answer.approvedVersion`. Worker recovery checks that version and the original actor, registration and task. Historical gate records remain readable. Recording an answer never ticks the task or grants a native permission.

### Private board requests in 2v

Compare the selected instruction with the full ordered edit, join option or draft path. A generic update or create leaves the change unsettled. Keep it in preview until a real choice binds the exact proposal. Dropping work, removing a dependency and unjoining retain their decision paths. Derive the actor, current plan, version and destination independently. Consume the original selection once and retain the same evidence through session cleanup. Verify the exact attempted publication and deletion before finishing an interrupted stub. See [2v evidence](research/phase-2v/2026-12-13-board-results.md).

Only explicit local status for a unique file-backed spec can skip unrelated frozen banners. Preserve board record errors, joined-plan validation, target checks, pending and cache warnings, and portfolio checks for other views. Observation grants no work or writer authority.

## Coordination at mutation boundaries

Apply the [execution capacity decision](ledger/decision-execution-capacity.md) at three different points. Cache only support for delegation for the same effective runtime and launch configuration. Recompute the machine-wide count of execution workers for every reservation under the shared lease. Obtain reviewer results from the worker during actual execution. Never use a free-reviewer count to decide whether to send the brief.

The existing `MACHINE_WORKERS` ceiling is six. A smaller configured crew cap still applies. Reuse the existing counters for active and blocked execution jobs and outstanding reservations. Exclude helper subagents, tools and separately counted babysitters. Never reuse a stale worker count or infer that a missing source has no jobs.

Planning reads may share a snapshot. Stale takeover, workspace placement/managed entry, pruning and worker-target reservation require a fresh bounded read at the mutation boundary under repository/workspace coordination. Reuse/extract existing exclusive/compare-and-remove mechanisms with owner fencing; do not add a database. A lock has an invocation-unique token/generation, not session ID alone. Never expire an uncertain active operation solely by elapsed time.

Managed claim/entry/launch and prune participate in the same workspace coordination contract. After acquiring the relevant lease, reread claim content and source coverage/occupation before applying a destructive change; invalidate stale previews. Uncoordinated arbitrary native/manual processes are outside this mutual-exclusion guarantee, and the adapter may not claim to fence them. Complete coverage and a fresh read are necessary even under the lease. Tests interleave a new/resumed managed session between discovery and removal.

For worker reservations (S) and crew activation (T), atomically reserve `(repository, run, phase-or-PR-target)` and one numbered slot before placement/external launch. Different invocation IDs do not permit duplicate target reservations. Persist run generation and merge/CAS state changes instead of overwriting another controller's writes. Two concurrent ticks cannot reserve the same target or exceed caps. Interrupted starting/unknown reservations hold capacity until authoritative reconciliation; release only a proved non-started operation.

Stopping transitions are `stopping`, `archive-pending`, `control-outcome-unknown`, then acknowledged closed. Tick ports return typed results; a failed stop/archive does not remove the launched entry or free its slot. This is a narrowly documented correction to current stop-as-void failure handling for both adapters, not a rewrite of crew success policy.

Completion evidence and control are fenced to the recorded owned turn/generation. A fresh observation of later unowned activity in the same thread prevents automatic interruption/archive and reports attention. Never use that continuation's final text as evidence for the original worker.

## Concrete integration seams

Phase 2b composes observations at the board and context loaders. Phases 2c and 2d carry verified references into session facts, claim commands, placement and prune. Phases 3b and 3d–3f supply lifecycle adapters to the existing crew factories. Phases 3c and 3g–3m connect them to scheduling. Use fixtures by default and isolate real native acceptance.

The context input/render separation and narrow `ContextDeps`/`PlacementDeps` extractions are completed foundations. Reuse the existing async loading → plain held/pack values → pure rendering/selection chain. For the phase 3 launch boundary, keep request options separate from dependencies and preserve the Claude fixtures.

Phase 2c and 2d identity migration touches `trees/find.ts`, `claims/held.ts`, `board/joins.ts`, `board/attribution.ts` and `claims/remote-take.ts`; `crew/overseer.ts` and worker-run identity move with Phase 3b. No raw-ID comparison may remain in identity joins merely because the new codecs are correct.

Launch keeps the existing terminal selection/rendering. Runtime selection is passed explicitly into the launch plan. The Claude adapter preserves `claude -n ...` and the existing background CLI contracts. Codex uses native skill syntax/explicit skill input, configured model/permissions and a proven client connection. Never translate `opus` into a guessed Codex model or copy Claude permission flags into Codex.

Crew policy keeps its current ownership filter, slot limits, parking, PR babysitting and close-out rules. Only roster, launch/control, CLI version and completion evidence are substituted. A mixed-runtime run routes each worker by its persisted handle. Archive is not delete; preserve native history/worktrees and never act on arbitrary sessions returned by a global list.

### Assembly boundaries for the overseer

[3g](research/phase-3g/2026-12-12-joined-start-results.md), [3h](research/phase-3h/2026-12-12-refill-results.md), [3i](research/phase-3i/2026-12-12-concurrency-results.md) and [3j](research/phase-3j/2026-12-12-board-results.md) established private paths with separate scheduling replies. 3gc supersedes that requirement across enrollment, concurrent lanes, observation, recovery, verified close and refill. The [private installed run](research/phase-6/2026-12-13-installed-one-spec.md) used the ordinary parser and built `JoinedCrew` from the verified project and installation. The restored public package lacks this assembly.

1. Verify [run authority](#request-and-run-authority) on every tick. For a named request stay within the registered spec. Revalidate the source-qualified controller and writer against the current registration under conditional write, including on retry. Retain the original run file and generation. For a board request retain the board registration, null spec and per-target owner and ship rules. Exclude foreign, paused, busy, unsafe and separately managed spec branches. Status cannot act. Pause prevents new starts while authorized close-out continues.
2. Refresh eligibility, active work, claims, participation, capacity, unresolved sends and predecessor landing under the applicable leases. Reserve before dispatch. Preserve sibling identity and prior generation. Reconnect the exact owned turn on restart or lost response. Never use a historical answer as a launch credential. Keep independent eligible lanes moving during a park.
3. Require the actual worker's scoped progress and handoff, terminal Crew line, verified commit and required landing, queue, release child and mirror readback, process and child termination and acknowledged archive. Seal each close beside its own dispatch. If the reservation disappears before durable close, reconcile first. Refill only after verified closure. Preserve uncertain starts, unowned later activity and unsupported cleanup holds.

Use each verified worker’s own plan version and saved source. During decision follow-up a sibling may register and ask a question. For a modified sibling question require an attributed answer and compare the document without the answer to its original Git blob. Reconcile unrelated drift. Keep existing release and archive requirements. The same question number in another spec has its own notice and decision.

The [3l named private crew](research/phase-3l/2026-12-12-held-results.md) can reserve an existing completed PR group when supplied a detailed PR reader. It checks joined documents, the list and detail, current linked checkout, file origin, base policy and deployment dependencies. Recheck the exact empty receiver before sending. Under 3gc reserve the eligible held group within the run and count it against the separate babysitter cap without asking again. Recover the qualified dispatch and original input on restart. Use the original snapshot for dispatch identity and historical receipt reconstruction only. Recheck live PR evidence independently. A fresh independent review verdict, even with verified process exit, leaves the slot occupied. Unattended action stays with 3m.

The [3gc private binding](research/phase-3gc/2026-12-13-run-results.md) keeps the original controller input, actor, installation and enrolled generation fixed across command restarts. Verify each qualified dispatch separately. Allow the sole owned execute worker to verify its exact writer and mirrored claim for the assigned per-group handoff. Keep ordinary writers, activation and rollback fenced. A code tick requires the attributed branch head on the permitted file origin. Verify the note, release child, mirror and archive separately. Stage the archive acknowledgement after final observation under the removal lease. Recover the close only with the original dispatch evidence and an absent reservation. A pause can retain verified close authority for that worker. Replaced runs cannot inherit it.

For [interactive delivery recovery](research/phase-3l/2026-12-12-delivery-results.md), count the original witnessed receiver during the initial inventory only for the matching held reconciliation. Keep ordinary pending-job refusals and the applicable authority, lease and observation checks intact. Use the managed planner for the exact serialized approval target.

For a changed reservation document, carry the physical instance of each unchanged row into a separate local witness keyed by the new file identity and content. A changed row starts with the current instance. A missing witness cannot validate an older receipt. Select follow-up by qualified send and match the exact owned handle. Verify concurrent registrations against their distinct worktrees. Keep the original generation across restart and reject a rotated run.


- For 3p bind direct launch or the latest eligible Next sessions selection without any previous publication answer. Preserve intervening menus, shared-tree deferral and per-row recovery. The command composes host delivery with placement. Keep `InteractiveRequest`, `LaunchEvidence` and `InteractiveTarget` as plain values. Remove the Codex receiver import, positional parameter extraction and mandatory Claude environment from `launch/continuation-entry.ts` when binding the route. Inject the selected operation. Recheck the chosen workspace immediately before each delivery and preserve partial results.
- Keep source selection and native transport out of scheduling. Use the existing `ManagedTickPorts`, `WorkerObserver`, `WorkerControlPort` and `WorkerAuthorityEvidence`. Validate wire data once in the adapter. Reuse `workerAuthority` for decisions under the lease. Keep display evidence separate from permission to act.
- Extend the existing wait, check, tick and close-out functions. The scheduler chooses work, the lifecycle adapter controls only the recorded turn, and the publication path supplies Git evidence. No second scheduler, duplicated host policies or general provider registry. Test dependency direction and refusals at these boundaries.

## Codex native boundary — proof required

Native observations on 0.167.0 are recorded in research. The initial established-library Unix WebSocket probe succeeded and proxy JSONL did not respond; Phase 1 subsequently proved native Bun Unix WebSocket on installed 1.4.4 for the configured source. Reuse that bounded result and existing transport instead of repeating library/platform research. Verify the configured endpoint when binding actual execution; record any genuinely necessary change. Broader hosts remain unproved.

Candidate lifecycle: `thread/start` → explicit name and canonical skill binding → `turn/start`; read via `thread/read`, `thread/loaded/list`, `thread/turns/list`, `thread/items/list`; control via `turn/interrupt` and `thread/archive`. The read-only probe did not exercise these writes. Disconnect survival, process-tree cancellation, pending approvals/questions and restart recovery must be proved before group S enables worker control and group T enables crew actions.

Lifecycle records: planned → starting → running → attention / finished / failed / interrupted → verified close-out → archived. A lost launch response is `outcome-unknown`, not failed/retryable. Persist the launch key before calling out; use existing atomic state helpers. Hold the slot until authoritative reconciliation identifies the worker. No blind retry of thread creation. An archive attempt never runs while an unacknowledged active turn or child process remains.

Phase 1 observed a yielded model exec surviving turn interruption on configured 0.167.0; exact native `thread/backgroundTerminals/terminate` then removed its marked parent/child/grandchild. Native terminal process IDs are not OS PIDs. Future worker control must account for yielded terminals and verify cleanup separately before archive/capacity release. This bounded single-source proof does not establish detached-process, approval-enabled or daemon-restart support; see `ledger/gotcha-native-interrupt-needs-terminal-cleanup.md`.

Completion evidence comes from the newest relevant owned turn. Native item pages contain wrappers `{turnId,item,...}`; assistant text is `item.text` for `item.type === "agentMessage"`. Prefer a final-phase report, but retain existing handoff/git/claim evidence requirements. Bound history reads, paginate explicitly and never infer completion from transport disconnect.

## Native skill, persona and hook binding

Keep canonical workflows/personas shared. Host entrypoints own syntax and tool mapping only. Phase 2 introduces minimum Codex bootstrap; 4 binds shared modes, 4c handles hooks and 4d connects handoff to fresh pickup. Local planning and review begin at 4a and 4b. Shared publication uses 2m. See the [integration order](design.md#integration-order). Bootstrap explicitly runs context/taxonomy/playbook setup and makes the runtime selected release available to commands; Claude's existing interpolation and skill-frontmatter hooks remain the compatibility path.

Register Codex lifecycle hooks through the Codex plugin manifest using a plugin-owned file outside Claude's default hook discovery path. Do not accidentally register duplicate global hooks for Claude. Native hook commands resolve `PLUGIN_ROOT`/compatibility root; never reference a user's home path or personal migration bridge.

Hook activity is gated by a spec-session registration keyed to the runtime session identity. Keep scoped checks out of ordinary chats. Preserve the existing lightweight warning for edited spec docs outside an active workflow. Clear/expire registrations at validated session end/explicit handoff policy, not every Stop event. Failed registration is reported; correctness-critical missing validation is not silently represented as active.

The adapter extracts all edited, added, deleted and moved paths from native patch payloads and reuses existing recall and file-check functions. Spec validation reads the resulting files after edit and emits model-visible native PostToolUse feedback; it cannot pretend to undo an applied edit. Recall remains pre-edit, per-session deduplicated and bounded. Tests must prove hook invocation in a fresh native session; testing the pure hook function is insufficient.

The pre-CP1 [private review invitation](research/phase-3o/2026-12-12-route-results.md) selects the initiating Codex installation or an explicit Codex request through the interactive controller. The approval binds the plan commit, author, checkout, branch, package, user and both socket identities. Inherit native permissions and model. Reserve one pickup in the author’s exclusive clone. Record its review route and bind a new, named, empty root before sending the brief and canonical skill.

For this route, a missing acknowledgment allows reconciliation only with the active original turn and its exact first message. A contradictory reply, unknown root or changed approval holds the reservation. Record the observed turn and message together. The independent reviewer checks the idle author and repeats the original selection check. Keep legacy text-only pickups and subsequent reviewer decisions separate. Use the separate [findings delivery](#phase-4i-private-findings-delivery) for publication.

The pre-CP1 [private panel](research/phase-4h/2026-12-12-panel-results.md) pins command deliveries and report contents across receiver calls. Verify the final council completion precedes the first specialist start. Retain incomplete results and check the actual native answers before accepting the synthesis. That path committed one new findings file only. See [4k delivery obligations](#phase-4i-private-findings-delivery) for the broader review contract. A lost acknowledgment requires the same reserved reviewer, recorded SHA, exact draft, original approvals and a released writer lock. Keep publication separate.

Review host binding resolves project overrides before plugin personas. When native roles are unavailable, use a built-in agent with the canonical persona explicitly loaded; never assume bundled Markdown defines a native custom agent. Any managed TOML wrappers use an owned namespace and manifest, never overwrite project/user roles, and update with the candidate release. Run the whole-spec council first, then all five independent review lenses including code-quality-reviewer. Preserve parallel execution. Verify the actual host can supply the required concurrency and report any gap. Do not introduce wrappers unless the capability probe shows they add value over explicit persona loading.

## Native packaging and existing release process

Use the existing manifests, marketplace metadata and scripts/version.py. Phase 2 ships minimum Codex entry/assets; 4–4d ship the remaining bindings and 4c includes hook definitions in candidate fingerprints. Keep paths relative to the plugin and avoid personal bridges or development checkouts. Check manifest/version agreement using existing checks.

The hosts own plugin installation, version selection and updates. Add no updater, freshness polling, coalescing helper, release-state records, scheduler, activation coordinator or diagnostic subsystem. Normal native install/discovery and hook review are acceptance checks in pr-opening.md. Use fresh-session recovery when an update invalidates an old helper path; no retention subsystem is planned.

Historical native installation/resource observations stay immutable. They establish limits, not a requirement to build replacement host machinery. Ownership compatibility and native hook trust remain gates on the respective implemented capabilities.

## File organization and structural gates

Reuse `tools/runtime/identity.ts`, `resolve-identity.ts`, `sessions.ts` (values), `read-sessions.ts` (composition), existing configured context commands and concrete `claude/`/`codex/` adapters. Add only capability-owned launch/worker/evidence wiring that its increment needs; illustrative `contracts.ts`/`system.ts` names are not new required layers. Hook host translation stays under `tools/hooks/`; normal release/version checks stay in the existing `scripts/`; no new update subsystem.

Every new non-data file ≤250 lines, function ≤50 lines, ≤4 parameters; split before extending an oversized touched unit. Pure mapping/policy tests need no native daemon. All boundary types are plain plugin values; wire/SDK objects stay inside adapters. Run the focused phase preflight before coding each phase; its source recon resolves concrete filenames and dependency choices, not new business decisions.

### Phase 3m · Named unattended PR close-out

The continuing named run uses the spec's ship policy, then the verified base settings, then a review hold. An explicit hold remains binding. A scoped auto observer has a distinct pinned method and no authority to merge or deploy itself. Keep the original active request and first worker turn. No separate scheduling, merge-confirmation or release conversation is introduced.

In the private recording path recheck the actual questions, review threads, exact approval, checks, current run and worker, linked checkout and origin under the workspace lease. A recorded merge attempt is exclusive. After an uncertain result, reconcile from the original dispatch and separate observations. Require matching method, reviewed head, default branch, deployment, terminal handoff and archive evidence. Keep the original scope if a claim, sibling or incomplete shutdown prevents release. A labelled hold leaves review open. See [attempt recovery](ledger/gotcha-pr-attempt.md). No installed or live operation is enabled.

## Selected interactive launches in 3p

The private controller accepts a canonical execute launch or displays Next sessions for the active request. A plain choice must immediately follow the displayed final message in that thread. The sender verifies the menu, actor, paired installations, writer generation, dependencies and assignment. Only the displayed execute rows in existing assigned checkouts are eligible. The user's host override applies to the selection. Handoff can also supply the menu after a verified close. The standalone menu has no publication dependency.

Record each row under its source session and selection turn. Bind the full target and reservation ID under the workspace lease before opening the terminal. Preserve refused rows, report deferred shared trees and stop at an unknown send. Reconciliation is limited to the original attempt. A witnessed pending receiver can satisfy inventory only for reconciliation. The normal writer and delivery checks still apply. An acknowledged terminal alone grants no pickup. Public capabilities and PR holds remain unchanged.

### Private field, card and sync requests in 2w

An explicit field edit, card update, source addition, record sync or linked PR status sync consumes the original selection. Preserve all [supplied operands](ledger/gotcha-card-instruction.md). Check the qualified actor, installation, checkout, destination, registration, generation, queue and selected revision independently. Only a verified standalone field stamp can end under its original instruction. Existing execution registrations stay open.

A record sync can replay one compatible attempted field or source owned by this editor. Check the original attempt chain and queue bytes. A conflict stays local. Discarding a refused owner or focus change requires a separate choice about the published value and exact pending item. A matching landed source can retire just its receipt alongside other queued work. Never replay those siblings.

Before reporting a successful managed send, read the exact attempted commit back from origin. An uncertain queued send retains its attempt. A direct PR status sync changes only the linked record state. A spent request cannot send again, including after an unchanged observation. Page, board and local status observation cannot supply write authority. See [2w results](research/phase-2w/2026-12-13-record-results.md).

## 2r · Progress authority

The ready marker identifies the running execute or confirmed resume turn that may record its own completed task. A later explicit update must identify the same held phase and verify the completed pickup. Recheck current writer, selection, checkout, claim, registration, evidence and versions. Apply a supported tick once and verify the result. A gate still requires its actual decision. Keep the claim and note.

File history binds each edit to the pickup receipt, selector, resolved text, evidence and active turn. A repeated selector in that turn cannot move to a different item. Joined progress compares the pickup plan and task definition, pins the write and reads the exact attributed transition. A matching published attempt can be reconciled without a send or another reply. A retry that sends again requires separate authority. An ambiguous result stays pending. Neither progress path grants publication of code or release of a claim.

### Phase 6 · Named crew command and lane evidence

The [2.93.3 implementation](research/phase-6/2026-12-15-ordinary-start-results.md) preserves older branches that have already shipped. The board records the chosen delivery branch through its cut and isolation flag. Lane bases, merge-back and the final PR use that same destination. An open PR or unresolved work blocks reuse. If an acknowledged turn initially has no visible message, [read the original turn again](ledger/gotcha-crew-input-visibility.md). Verify the predecessor’s handoff in the next worker’s actual context.

#### Earlier private implementation

The [private caller](research/phase-6/2026-12-13-installed-crew-results.md) accepts the loaded skill, content revision and original named argument text without a legacy pilot path. Preserve the canonical skill for a reserved first execute turn. Require the installation, machine, project, controller and exact owned turn independently. Ordinary pilot requests retain their isolation argument and restrictions.

Observe the assigned worker during its own mirrored claim. Use a new registry observation for each pass and retain the original enrollment. The driver may observe after dispatch, wait on a verified busy assignment and select again after a sealed close. A missing choice or generic refusal cannot justify dispatch. Never issue a new request on behalf of the user.

For a verified private local origin, include placed lanes even at the default-branch commit. Require matching canonical fetch and push paths, a sibling bare origin without upstreams and the current writer generation. The local Git service has no hosted PRs. The overseer retains the PR decision. All other projects keep their existing PR rules.

Prepare an assigned lane against the mirrored claim before coding. Preserve that preparation separately from the final handoff. The task evidence names the worker commit on its own lane. Require the tested commit to contain the current spec and default tips. Keep the trusted gate mapping and exact attempted send per dispatch. Check both lane and spec refs again through release and archive. Unresolved prior work, failed checks or moved tips preserve ownership.

### Bounded installed assembly

The [verified exclusive writer](ledger/decision-exclusive-crew-writers.md) extends the earlier paired-only restriction for a provisioned disposable project. Use the machine census, live source coverage and current exclusive registration together. A frozen external observer can have a direct idle helper still loaded in its recorded directory after the root unloads. Require verified direct ancestry and reject conflicting fork evidence, continuations, attention or execution-labelled work. Never create a session for the absent root.

See the [combined case](research/phase-6/2026-12-13-crew-groups-results.md) and the installed result above. The original worker command includes the asset and context check. Preserve its exact first output line and the subsequent independently observed process group evidence. The controller observes before any worker mutation and checks the matching archive and descendant histories before removal. Require the complete review history for every direct helper. Match the loaded subset to the live roster and verify idle state and empty terminals. An unloaded helper requires a verified tool-free report, matching ancestry and no later activity. Keep all other workspace protections.

At verified completion, check the originally open work against sealed dispatches and destination refs. End only the current controller registration with a conditional board update under the machine and workspace leases. Verify the exact resulting child, finish the run and restore the original machine membership. Preserve the protective floor, receipts and any uncertain attempt.

#### Native delegation evidence

On the activity-event host, bind the actual read-only input and acknowledgement to the completed controller turn. Require one ordered start and completion for the same direct helper path and identity, inherited model and effort, parent session, checkout and the acknowledged root turn. The child may have a tool-free reasoning and final report history without a user item only under this independent binding. A wait with empty recipients confers no identity. Keep explicit spawn receipts and their original input checks separate.

Worker history arrives newest first. Pair events in execution order. Verify the stamped handoff against the published commit and footer, then check the latest answer for agreement. Use the effective board note, including queued edits, in the next worker pack. Recheck direct children, terminal absence and archived identities and bind the original histories into the handoff. Conflicting representations, changed bindings and additional work preserve the hold.
