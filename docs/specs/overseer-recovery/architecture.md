# Architecture for reliable parallel work

A contributor should be able to answer “Why is this task waiting?” from one decision and its inputs. A user should be able to return to an interrupted review and see what landed. The [investigation](research/2026-12-28-wave-2-coordination.md) documents failures and limits of the evidence.

## Ownership

Start with working operations. Keep a rule near the concept it defines, separate the sequence of actions from that rule, and let the entry supply only the capabilities a caller needs. The table maps responsibilities to existing implementation sites under `skills/spec/tools/`. It does not require a directory migration.

| Responsibility | Start here | Boundary and removal |
| --- | --- | --- |
| Domain model | `plan/ops`, `plan/revision/approvals.ts`, `core/phase-edges.ts`, `ready/refs.ts`, `crew/rules` | Pure invariants over typed inputs. Preserve task identity and approvals, reject cycles, resolve dependencies and determine valid transitions. Remove file, clock, host, network and prose dependencies. |
| Business workflows | `plan/revision/save.ts`, `crew/actions`, `crew/claim-for-worker.ts` | Coordinate preview, authorization, apply, launch, close and recovery. Invoke the same domain decisions from either host. Remove caller-specific interpretations and decisions about where to read. |
| Project state | `plan/read-plans.ts`, `record/read.ts`, `record/with-unsent.ts`, `sync/round.ts` | Give each operation a consistent observation with versions and outstanding changes. A clone knows which objects it has. The hub records local work and confirmed observations. Origin owns published refs and claims. Retain explicit clone diagnostics. |
| Concurrency | `record/next-group.ts`, `core/land-on-ref.ts`, `hub/lease.ts`, `publish/destination-turn.ts` | Derive conflict scope from the operation, including graph edges, ownership and paths. Reserve only the affected resource. Preserve atomic multi-ref writes, protected checkout identity and destination order. Never lock a project during integration. |
| Infrastructure | `record/ref.ts`, `sync/fetch.ts`, `publish/`, `hub/`, `runtime/claude/`, `runtime/codex/` | Translate Git, database and host results once. Reuse the existing runner, durable attempts, hub and sender. Do not add another queue, coordination service, blanket timeout or generic dependency tracker. |
| Presentation | `commands/`, `ready/render.ts`, `plan/revision/view.ts`, mode guides | Accept requests and explain typed results. Keep stable command output where callers rely on it. A translated message, reordered JSON object or capacity hint must not change transaction identity. |
| Testing | `tests/simulator/`, `tests/fake-record.ts`, existing caller fixtures | Exercise the shipped rules with independent observations and interrupted effects. Keep real Git for boundaries where Git itself decides the result. |

Domain rules take data and return decisions. Workflows depend on those rules and small interfaces. Concrete adapters implement the interfaces. Rendering consumes results. Only the entry assembles the dependencies. Do not inject a general project object with read, write, launch and publication access into every caller.

### Revision through the normal entry

1. Resolve the plan's current home. For linked review corrections, preserve the original reports and skip re-enrollment when the existing record proves it. Keep isolated single-task edits and genuine file migration working.
2. Build a structured change containing authorized subjects, task IDs, reviewed wording, changed fields, prerequisites, questions, holders and relevant document outputs. Derive a report separately. Resolve incoming waits, whole-spec references and transfers as data with a source and destination. Delete the English prefix and filename tests in preview and approval decisions.
3. Preview without sending local changes. At apply, recheck current authority, plan version semantics, affected pending changes, claims, release holds, phase guidance, moved approvals and graph effects. Use the existing verified record and write planner. Do not rely on a phase number alone for conflict detection.
4. An unrelated completion may advance the record. Rebuild on the new base and compare the reviewed effects. Preserve the completion. A competing edit to the reviewed wording, assignment, dependency or approval invalidates the affected proposal. Keep a transfer atomic. Never auto-split a reviewed batch to escape a conflict.
5. Use stable operation identity distinct from rendering. Preserve array order, exact wording and scope. Recognize older receipts. A matching current lastRevision is useful positive evidence. Its absence after a later revision does not prove the operation never landed. Use the accepted commit directly when possible and reconcile reachable evidence for an ambiguous result. Verify both refs and scoped file outputs for coupled writes. Reconcile local checkout catch-up separately.

Bind identity to the original authorized proposal and its scope. Hold that identity fixed across a retry on a newer base. Exercise a second authorized addition with identical wording from a later preview. It gets its own task ID. Replaying the first preview after both commits must recognize only the first operation and create nothing.

Use the accepted tip from `writeRecord` first. For an uncertain reply trace only affected documents from the original base using `RecordHistory.versions` as in `sync/note-stands.ts`. Preserve the accepting commit ID in the history evidence where needed. A transfer needs one record commit containing both changes. Check the paired file commit and scoped outputs at acceptance, then containment and subsequent edits as in `publish/save-send.ts`. Missing or replaced history leaves the attempt unresolved. Avoid a full log scan on ordinary success or a parallel receipt store.

Order intersecting plan changes and claims at origin. Listing claims immediately before writing the board leaves a race because the refs differ. Reuse recoverable remote claim attempts and the existing conditional writes. Protect each affected phase through publication and revalidate the plan for a later claimant before work starts. A transient reservation must yield to an existing claim, recover after interruption and remain safe for older clients. Leave unrelated phases available.

### Scheduling and recovery

Use the hub's current observation for prediction. Confirm affected facts again at the external action. Keep caller-visible states for pending, confirmed, missing and unknown. A generic freshness bit cannot authorize a write. Never erase a known restriction solely because a refresh failed.

Collect remote branch IDs once per coherent project observation. Schedule ready operations independently of slow I/O. Reuse leases for worker turns and destination serialization. Maintain queued record ordering, legitimate release barriers, hook checks and approval evidence. Preserve the five-worker case in [design](design.md#five-workers-on-two-specs).

Use the real scheduling and delivery adapters with a controlled runner. Hold one destination open and observe a different delivery and an eligible start before unblocking it. A promise around synchronous Git or a wait for the entire batch still blocks work. Reuse nonblocking runners or isolate blocking operations. Serialize shared document publication even across distinct lane branches. Keep unrelated work outside that turn.

Start with five eligible groups and sufficient capacity, with B3 still waiting. Use the real scope, picker, placement and claim paths. For a board-wide crew use per-group branches and retain the exclusion of named crews and shared layouts. Permit distinct groups of one spec only when independent checkout and publication destinations are established. Serialize shared document writes and keep uncertain overlap held. For two named crews use one shared layout per spec and test two writes to the same branch. Both runs must admit three workers on A and two on B before testing progress. Pre-populated assignments prove only collection.

| External outcome | Required action |
| --- | --- |
| Proven never issued | Reconcile reservations and resume on the selected host if still eligible. |
| In progress | Continue independent work and observe the same attempt. |
| Confirmed | Persist proof, finish remaining obligations and wake affected consumers. |
| Confirmed collision | Re-evaluate the affected inputs against the newer version. Keep valid peer work. |
| Permanent refusal | Report the actual cause once and preserve the work. No blind retries. |
| Unknown | Look up the original destination and identity. Without evidence retain the attempt, holds and assignments. |

Keep approval, retry and takeover rights unchanged. In particular, a pending local update, a branch push, a merged PR and a deployment each answer different questions.

## Seven enforcement commitments

The names below specify the intended restrictions. Prefer an existing type, Bun rule or shared structural check when it covers the failure. A custom rule is warranted where the existing mechanism misses a real regression. Keep the rationale and equivalent safeguard discoverable when a type replaces a named rule.

| Commitment | Mechanism | Proof in the same change |
| --- | --- | --- |
| 1. Dependency direction | Bun `import/no-cycle`, `import/no-restricted-paths`, `no-restricted-imports`. Limit private API imports and cross-workflow internals with `spec/public-api-only` and `spec/no-cross-workflow-imports` or equivalent import zones. | An indirect cycle and an import through a forbidden helper fail. Public types and a legal adapter pass. Break the existing cycle before making the rule a blanket error. |
| 2. Project-specific restrictions | Use `spec/pure-domain`, `spec/no-storage-selection`, `spec/no-raw-git`, `spec/no-raw-sql`, `spec/no-rendered-decisions`, `spec/no-implicit-global-wait`, `spec/no-preview-as-identity`, `spec/read-only-queries` and `spec/no-ad-hoc-retry` where equivalent capability types or built-ins cannot enforce them. | Catch host calls or state selection in rules, unscoped revision waits, rendering used as authority, and launch dependencies in previews. Permit explicit full exports, checkout diagnostics and real adapter operations. |
| 3. Repair real violations | Replace formatted dependency strings, stale clone selection, launch construction during observation and the whole-preview guard at their callers. | Old failing inputs and a valid near miss for each. Delete superseded code and its exceptions. |
| 4. Type-level checks | Use discriminated outcomes and narrow read capabilities. Apply `typescript/switch-exhaustiveness-check`, `typescript/no-floating-promises`, `typescript/no-misused-promises`, `no-restricted-globals` and `no-restricted-syntax` where applicable. | A missing outcome case or abandoned publication promise fails. Keep intentional supervised background work explicit. Keep type-aware work in the normal gate if too costly per edit. |
| 5. Behavior beyond lint | Extend runtime boundaries, host decisions and the existing simulator. Separate clone, hub, origin and provider observations. | A helper cannot bypass the boundary. Exercise late claims, stalled workers, out-of-order scans, missing receipts, takeover and duplicate prevention. |
| 6. Verify the checkers | Use the actual Bun 1.5 project configuration, AST helpers and both edit registrations. Keep custom plugins development-only. | Demonstrate a violating and allowed example through the configured checker, including an aliased import and a ten-file edit. Distinguish simulated events from confirmed live delivery. |
| 7. Prevent regression | Include architecture checks in `bun run verify` and ordinary CI even when the selector sees only edited tests. Existing violations have a precise scope and owner. New violations fail immediately. | A new or widened exception fails. Remove healed entries with their old code. No broad exclusions, arbitrary file-size or import quotas, separate toolchain or standalone verification phase. |

Each release identifies the single surviving owner, the deleted path and the behavior that now fails a check if reintroduced. Phase 5 establishes shared enforcement. Every other phase carries its own protection, including phases delivered earlier. Phase 11 removes remaining bypasses across the migrated paths. Observation can use narrow capabilities and existing boundary tests while the general rules land. Phase 11 consumes the configured checks and removes the remaining exceptions.

## Evidence and scope

Use ordinary review, plan, crew and handoff entry points. For the same inputs record how many times Git was contacted, which objects were needed and what the user had to repeat. Warm local reads should need no remote round trip for already available facts. An already-joined revision should not issue an additional join. Aim for one coherent remote observation per attempt, fetching only missing objects, plus the necessary protected writes. No subsecond guarantee for a remote write. Avoid a permanent timing suite.

Keep file plans, joined plans, both hosts, older active installations, signed distribution, existing project settings and independent private Git servers working. No participant should need a new command or manual restart for routine contention. Keep implementation, independent review, publication authority, merges and deployments separate.
