# Coordinator contract

Apply the [approved design](design.md) through the ordinary installed commands. Source paths below start at `skills/spec/tools/`. [Main at creation](research/2026-12-20-wave-4-current-main.md) includes #119–121. The [lab](research/2026-12-20-wave-3-isolated-experiments.md) predates them. Prove the final behavior on the current candidate.

## 1. Process and authority

One coordinator per local user and machine, across enrolled repositories and both hosts. The verified foreground start or resume ensures it exists as part of the normal request. No global installation, login task, public port or manual service command. Exit after the last run and any safe reconciliation drain. A paused run can stay on disk without a resident process. Ordinary non-crew sessions do no discovery or scheduling work.

- Use the existing private machine directory and enrollment epoch. Follow the launcher-confirmed child pattern in `page/process.ts`. Create an exclusive startup record, bind a private Unix socket and confirm the exact child before enabling effects. Record process start identity, instance nonce, protocol and package revision. A late child cannot replace the winner. A reused PID or socket path is insufficient proof.
- During verified startup or resume, use `localEnrollment` and `prepareMachine` to establish membership before delegation, even with zero workers. A readiness preview only projects membership. Find runs again from verified members, including a new repository that has never reserved a place. Reconcile any interrupted enrollment as described in [contract 5](#5-interruption-and-compatibility).
- Store one versioned section in the existing run file, following `crew/wait-state.ts`. Key it by canonical Git common directory, run filename and generation. Bind runner, source, machine epoch, checkout, controller revision, delegation revision, approved scope, pinned package and allowed operations. Reject duplicate, malformed or mismatched grants. A new file beside the run breaks strict readers. Never persist plaintext prompts, credentials or copied live session environment in this section.
- Keep the foreground checks in `commands/crew.ts` and `runtime/codex/native-crew.ts`. Give the coordinator a separate typed caller with a restricted dispatch surface. Never set a synthetic native ID, pass a stored controller token as proof of an active chat or rely on the default Claude adapter. Bind each host explicitly to the verified installation. Keep existing workers on their assigned revision.
- A delegated action must still match the active run, machine, repository, scope, owner, package, writer rules and latest board. Verify before admission, after placement, at send and before retirement. Use the same controller serialization as foreground work. Check state **and** delegation revision because pause and resume can retain a controller token. Pause, handoff, stop and transfer invalidate the old grant before another send. A late receipt may settle its own attempt only.
- Closing a chat or an ordinary model turn does not revoke a valid run. Explicit stop disables further scheduling. A user pause permits observation and verified close-out of existing work only. Resume issues a fresh delegation after normal checks. Preserve unverified work on any authority mismatch. If delegation is unsupported, expose the existing foreground workflow without leaving two schedulers active.

**When a run can start work.** Process startup alone confers no permission to refill. The verified foreground path completes setup, including skip instructions, parks, ship decisions and required notes. On resume reconcile the original assignments first. Use the existing targeted launch for eligible stood-down work in its saved checkout before fresh picks. Keep unresolved guidance with the overseer. Activate only on the first normal scheduling decision after setup, recording the exact first assignment or a verified empty wait. Repeated entry preserves the existing allowance and pending attempts. No extra prompt or command for Anton.

**Revocation.** Save the change of state or owner and invalidation of its grant in one conditional replacement under controller serialization. A valid pause or stop contending with a read takes priority over the next send. Record the pending request against the current owner and delegation before waiting for exclusive access. Recheck it at each send, finish the transition through the same call and distinguish a real transfer from contention. Reconcile an interrupted transition before starting again. A send already issued remains accounted for. Resume requires a fresh grant. If older writers can pause and resume without invalidating it, keep delegated effects off until control is compatible. Worker handoff triggers close-out. Controller handoff revokes the grant.

**Process boundary.** The coordinator owns timers and dispatches bounded, short-lived scheduling passes. Bind each pass to its own repository, host and package. Use the ordinary writer lease and launcher identity for effects. Run synchronous Git, PR and host reads outside the shared timer loop. A slow repository must leave other passes and deadlines responsive. A timeout signals uncertainty. Verify the actual launcher and any writers have exited before reclaiming interrupted preparation.

**Effects in A.** Use the existing selection and close-out decisions with restricted ports. Start delegated reads with `loadObservedBoardInputs`. Filter before any reconciliation. Do not synchronize unrelated PRs, clear independent preparations or act on another run's jobs. Shared machine accounting may verify a terminal receipt against its exact reservation under the existing transaction. It cannot take over the foreign run, release its claim or alter its board. Preserve foreground behavior.

**One successor in A.** Bind the permission to the first worker's verified handoff and the successor attempt before dispatch. A foreground launch of that successor satisfies the same limit. Distinguish confirmed start, proven cancellation, possible send and held work in the launch result. A possible send prevents fallback to a sibling even across retries and restarts. Only proven non-send restores the allowance. Separate this decision from text rendering and retain ordinary fallback after cancelled placement. D extends the same path to routine refill.

Codex can save a thread and input digest before `turn/start`. Keep durable evidence when the final guard refused before submission. Match the exact attempt, unchanged checkout, claims, host history and ended writer before withdrawing an unsent reservation. Absence of a turn or acknowledgement alone proves nothing. Preserve a possible send until matching readback. A late reply cannot authorize a replacement.

**Acceptance boundary.** The original turn must have finished before the first worker hands off. A second real, eligible worker must start exactly once with no further overseer model request. No held provider response, synthetic heartbeat, background user input or change to the active-root requirement counts. Demonstrate refusal on a stale grant with the same fixtures.

### Phase 1 implementation

The run's `Delegated successor` section uses version 1. A successful named tick with the controller value binds one first execution in `watch`. A verified published retirement moves it to `ready`. Before worker dispatch the run records `attempt` and the exact reservation key. An uncertain result retains that charge. A proved cancellation can return it to `ready`. A second retirement spends the allowance. A failed first pickup holds it. Scheduling checks phase completion independently.

The machine directory holds `coordinator.json` and the private `c.sock`. The parent verifies the package, nonce, PID and process start. A separate pass uses the ordinary writer for at most two minutes. A timeout alone gives no cleanup authority. The current clock checks enrolled run files and schedules each active run at most once per 20 seconds. A single active pass excludes a duplicate for that path.

A pending pause is recorded in the repository state directory before contention. The saved scheduling revision changes with the pause. See [the run witness](ledger/decision-run-witness.md) for older callers and [the phase evidence](research/phase-1/2026-12-20-1.5-proof.md) for verification limits.

## 2. Signals and decisions

```text
host status / repository change / timer / saved offer
      → identify affected runs → coalesce → read current facts
      → compare with handled facts → authorize a scoped scheduling pass
      → record only the decisions actually handled
```

A hint carries only a kind, source, run or repository key and optional affected ID or revision. No command, prompt or permission travels in a hint. A socket sender can request a recheck, never a launch. Read-only listeners must avoid the message reconciliation side effects in `worker-status.ts` and the board writes possible during a tick with launches suppressed.

Subscribe before taking the first sample. Immediately compare persisted facts on start and reconnect. Use one pending recheck per run, with another pass when a change arrives during a read. Do not postpone the fallback deadline on a stream of irrelevant events. Preserve explicit wait intervals. Start with the current 20 s local, 60 s remote and 30 minute heartbeat defaults. Tune after comparison. Preserve the last verified state across failures. Report sustained unavailability and recover independently per source.

| Source | Signal and verification |
|---|---|
| Codex | Filter status frames from the configured server. Check assignment, latest turn, actions, helpers and terminals before treating a worker as stopped. No writer attachment for monitoring. |
| Claude Code | Use available job or hook hints and the verified job inventory. Keep timed roster reads where delivery is unreliable. A processless job can still hold capacity. |
| Local repository | Watch relevant parent directories for replaced files. Recheck run, claims, reservations, outstanding edits, outbox and handoffs. Preserve unconsumed notices. |
| Remote and dependencies | Read the board and claim refs, plus only relevant producer specs, approval and deployment evidence. Whole-board runs need the eligible set even with no launched IDs. Use the existing PR reader for held PRs, including an empty roster. A record change alone cannot reveal every GitHub decision. |
| Capacity | A verified stop, cancellation or retirement can change room. Recheck on the normal reservation path and reconcile periodically. Never equate file deletion or a checked task with free capacity. |

Save only the versions used to make the decision. The tick carries the original claim sample through selection. `sampleDecision` prepares the comparison before selection and saves it afterwards. A later sample belongs to the next pass. Release a blocking claim between selection and saving, drop the hint and prove the fallback still picks up the work.

A quiet change stays inside the coordinator. Route routine questions to the current overseer and approval gates to the authorized person. Keep unresolved items visible by run, decision and revision. Track delivery separately for each controller incarnation. On transfer the successor sees outstanding items even if the predecessor was notified. Reject a late answer under the displaced controller. Use the existing foreground wait when active. A disconnected owner retains a visible pending reason. No fabricated user message, cross-crew broadcast or approval. Confirm actual delivery on each host before claiming automatic notification.

### Phase 2 implementation

The private socket accepts a scoped recheck through `sendRecheck(directory, { grant, kind: "capacity" })` in `crew/coordinator-process.ts`. The key is the active grant ID. Persist an offer before sending. Receipt never reserves a place. Keep normal admission checks and retry on the timer. Phase 2 owns no queue writes.

Foreground waits use the last verified controller decision even with no launched IDs. The coordinator subscribes per active named grant, runs one isolated child per path and retains one pending recheck. The child compares watch-stage facts before entering the existing scheduling path. The grant still limits routine starts. A delegated pass leaves owner notices for foreground handling. See [phase evidence](research/phase-2/2026-12-20-2.1-results.md).

## 3. One fair queue

Keep the machine limit of six and existing per-run caps. Count independent executions and unresolved launches. Babysitters keep their separate capacity. Reuse `crew/managed-run-capacity.ts`, `ordinary-recovery.ts` and `reservations.ts`. Distinguish a verified free place from the retained target and internal slot ID.

1. Ask ordinary selection for an eligible candidate independently of machine fullness. Verify local room using the actual count. A held plan, paused run, empty candidate set or own cap confers no queue position. Do not infer demand from a printed refusal or an empty preview.
2. Serialize requests in the machine directory using the shared capacity decision. Each eligible run has one record with generation, controller and delegation revisions, unique monotonically ordered position and requested work reference. Repeated ticks preserve position. Simultaneous arrivals follow successful serialized insertion. Independent work cannot take an offered place. A matching pickup reuses the existing reservation.
3. Under the same lock reconcile prior offers with committed attempts. Subtract occupied places and outstanding **unused** offers once. Offer up to that many places to distinct eligible runs in order. An offer has an ID, recipient, run revisions, deadline and intended attempt identity. Save it before notifying only that recipient. Do not hold the lock while waiting for the model, a socket reply or another controller.
4. Recheck controller, plan, local cap and target at redemption. For a new start, allocate the launch key once before the first durable write and carry it through `reserveWorker`. For a resume, match the existing assignment **and** this message attempt's sender nonce and input evidence. The old reservation alone proves nothing about a new resume. Reconcile the matching committed attempt first, even after a lost reply. Count one charge across both records. A successful crew with remaining demand rejoins at the tail. Preserve ordinary parallel filling when nobody else is waiting.
5. Withdraw paused, superseded and ineligible requests. Give an unresponsive recipient a bounded offer window measured by an injectable monotonic clock. Invalidate unused offers from a prior clock lifetime. Recheck deadlines even without further events. Expiry removes the unused offer and its queue position. Advance the next eligible waiter immediately. A returning recipient enters at the back after fresh validation. Never expire an assignment, uncertain send or claim on that basis.

Cover automatic picks, targeted work, continuation, independent execution, same-phase relaunch and the separate execution-resume path. An active steer consumes no extra place. Preserve lock order from run control to machine admission to repository transaction. Never acquire another run's controller while holding the machine lock. Revalidate any outside observation under that lock.

### Phase 3 implementation

Ordinary starts and execution resumes share the [versioned admission lock](ledger/decision-admission-fence.md). The machine directory holds `slot-queue.json` with the enrollment epoch, sequence and checked rows. Each offer lasts 45 seconds of system uptime within one boot. The active coordinator checks for expiry and owner changes every two seconds. Admission always checks the current queue. Independent starts can use only unoffered capacity. A successful crew with another eligible request joins behind existing waiters.

Only a saved grant can receive the phase 2 capacity hint. A crew without a grant still participates on ordinary rechecks. New resume receipts keep the exact sender and input evidence on the existing worker. An uncertain send keeps that execution charged while other slots remain available. See [the trial](research/phase-3/2026-12-20-3.1-results.md).

## 4. Routine scheduling and escalation

Use a single scheduling decision path for interactive and delegated calls. Let the scheduler return typed outcomes before rendering the existing command text. Distinguish work started, work reconciled, waiting for capacity, waiting for a prerequisite, decision needed, observation unavailable and complete. Scope every action to the current run. A routine pass may observe, verify handoffs, retire proven assignments under existing policy, schedule eligible execution and reconcile an exact prior operation. Workers retain normal responsibility for code, claims and publication.

Keep judgment with the overseer. Route unclear overlap, plan repair, changed scope, ambiguous ownership, held review and release decisions to the existing owner. Preserve the existing PR workflow and already authorized automatic steps. The coordinator acquires no new right to answer a gate, take over, merge, deploy, release or interrupt a worker. Use the same release-hold checks as foreground scheduling. Revalidate before effects even if a notice arrived just after a pick.

Run one scheduling pass per run at a time. A foreground tick and a coordinator wake must converge on the same reservations. Keep independent work moving during a blocked observation without claiming complete capacity evidence. An empty roster is a waiting condition until the existing completion checks prove otherwise.

### Phase 4 implementation

A normal controller tick in either scope issues a version 2 routine grant after selection and before queue admission. It verifies the coordinator against the witnessed run. The grant covers eligible executions only. Version 1 remains a single successor. The existing reservation binds each individual send. The run lock outside the crew folder covers selection through parallel placement and reporting. Short controller locks still allow revocation during placement.

The coordinator compares new offer IDs on its queue sweep. A timer also revisits waiting demand when no offer was written. The child checks ownership and enters ordinary admission. The run keeps fingerprints of decisions separately from observed changes. A foreground tick reports new question versions and retains outstanding counts. An active wait follows the current run through worker changes. Without a connected owner, status and the next ordinary tick carry the pending decision. See [phase evidence](research/phase-4/2026-12-20-4.1-results.md).

## 5. Interruption and compatibility

Persist the smallest missing facts alongside existing receipts. Use exclusive creation and conditional replacement. Reuse the original assignment, machine membership and launch records. No global append-only event log. A restart must read run state, authority, queue, reservations, claims, pending sends, current board and actual host history before new effects. Rebuild subscriptions from these facts.

| Interruption | Required result |
|---|---|
| Startup dies before confirmation | No child may act on a late reply. A normal retry selects one confirmed process. |
| Process exits inside a protected write | From A, identify the exact acquisition and process lifetime for the machine lock and conditional changes to controller, run and reservation files. Verify death and unchanged ownership under exclusive recovery. Reconcile saved work before retry. Preserve live, unidentified and replaced locks. A resume token follows the message protocol below. |
| Enrollment stops between writes | Follow the retirement intent pattern. Retain the exact prior and intended membership, epoch, bindings and revisions before the first write. Recover before normal index rejection. Finish only the matching transition under exclusive access, keeping every previous member and charge. Unrelated corruption, replacement or rollback stays held. |
| Offer issued but unused | Recover the same turn, or pass it on after verified loss of eligibility or expiry. |
| Reservation written before send | Reconcile the exact reservation. Release only proven unsent work under the existing recovery rules. |
| Send may have happened | Keep it charged until verified. No second assignment, free slot or forced shutdown based on silence. |
| Resume lock acquired or removed mid-update | Use #120 message and process evidence. Recover an exact completed transition idempotently. Never delete another writer's lock or rely on age. |
| Coordinator or owner disappears | Re-establish one owner through the normal lifecycle. Preserve questions, worktrees, partial commits, holds and claims. Keep visible uncertainty if authority cannot be established. |

The active lifetime needs a bounded restart path independent of another model request. Test a supervised child with a user-scoped lifecycle owner and bounded restart after failure. No always-on service. If all local processes die, use the next legitimate host entry to recover and report the gap. Never promise a signal can restart a dead machine. A permanent refusal or crash loop needs one actionable report.

Older builds can ignore new queue metadata or discount an obsolete stopped-worker snapshot. Keep new records separate from strict readers. Verify compatible admission across participants before enabling competing automatic starts. Retain safe legacy operation where possible. Do not rely on the presence of a lock after a resume has finished. Reconcile old jobs under their original authority and avoid forcing a global reset. Rollback stops new delegated work before reverting to foreground scheduling.

### Phase 5 implementation

The coordinator starts a detached monitor before binding its private socket. The monitor observes only its parent. Normal idle exit checks the enrolled grants under the startup lock and removes the receipt. After an abrupt exit the monitor can replace only its exact confirmed parent. Three automatic restarts use increasing delays of 250, 500 and 1000 ms. If all processes exit, the next ordinary start, resume or eligible controller tick can recover and reports the interruption. A live incompatible coordinator blocks replacement. Pause and drain before changing packages.

The replacement reconciles enrollment, reads witnessed grants, rebuilds listeners and checks the saved queue. A staged run witness survives process loss during retirement. A scheduled Codex pass reconciles messages under its own writer lease with the current run, grant, package, roster and worker identity. The signal listener stays read-only. A pause and resume invalidates in-flight message authority even when the controller token stays the same. See [phase evidence](research/phase-5/2026-12-20-5.1-results.md).

## 6. Shared observation and measurement

Share one in-flight origin advertisement only within a verified repository, remote and access context. Filter per-run facts independently. Share compatible roster and listener work per host. Never reuse a caller identity or approval across actions. Track useful wakes, coalesced hints, fallback checks, admissions, worker starts, unresolved attempts, wait position and last confirmed progress. Keep successful conversations quiet. Do not collect raw prompts, private paths, credentials or transcripts.

Compare matched quiet and busy runs, using the same build inputs, host versions, hardware and controller counts. Include failures. Record sample sizes, median, p95 and worst time from signal to verification and from offer to actual start. Count checks, launches and model requests separately. Include cold startup, idle resource use and shutdown. The five-crew baseline was 455 roster samples and 155 remote checks in 30 simulated minutes. With one origin and aligned schedules, 31 advertisements is a comparison target, never a guarantee across unrelated repositories. Reject lost work, duplicate launches, a seventh execution, unjustified wakes or hidden failures regardless of speed.

### Phase 6 implementation

The coordinator shares directory subscriptions and one filtered Codex status stream. Each due group uses a private channel for the validated Claude roster and origin advertisement. The same machine membership, checkout, repository, runtime and home must match. Git configuration separates origin reads within the group. A changed coordinator access environment prevents reuse. A lone child skips the channel. Each child retains its own evidence comparison, PR reads, deadlines, worker handle checks and authority. The first reader performs the blocking call. Other readers can fall back after the bounded wait.

The private socket answers status for a current grant using in-memory results and deadlines. Restart clears those times. Successful reads, source failures and witnessed launches or close-outs are separate facts. A missing sample grants no authority. Preview filters expired and consumed turns and accounts for older demand before predicting picks. See the [combined evidence and limits](research/phase-6/2026-12-20-6.1-results.md).

At handoff, the parallel babysitter recovery work also changed the recoverLaunches call in commands/crew/tick-refill.ts to pass world.claims. Preserve that argument alongside the scheduling changes when those branches meet. The integration evidence predates that separate change.
