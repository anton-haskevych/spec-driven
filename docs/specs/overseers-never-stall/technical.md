# Coordinator contract

Apply the [approved design](design.md) through the ordinary installed commands. Source paths below start at `skills/spec/tools/`. [Main at creation](research/2026-12-20-wave-4-current-main.md) includes #119–121. The [lab](research/2026-12-20-wave-3-isolated-experiments.md) predates them. Prove the final behavior on the current candidate.

## 1. Process and authority

One coordinator per local user and machine, across enrolled repositories and both hosts. The verified foreground start or resume ensures it exists as part of the normal request. No global installation, login task, public port or manual service command. Exit after the last run and any safe reconciliation drain. A paused run can stay on disk without a resident process. Ordinary non-crew sessions do no discovery or scheduling work.

- Use the existing private machine directory and enrollment epoch. Follow the launcher-confirmed child pattern in `page/process.ts`. Create an exclusive startup record, bind a private Unix socket and confirm the exact child before enabling effects. Record process start identity, instance nonce, protocol and package revision. A late child cannot replace the winner. A reused PID or socket path is insufficient proof.
- Keep control in the existing run file. Store a separate versioned delegation beside that run, keyed by canonical Git common directory, run filename and generation. Bind runner, source, machine epoch, checkout, current controller revision, delegation revision, approved run scope, pinned package and allowed operations. Grant it only inside a verified ordinary start or resume. Repeated startup reconciles the existing record. No plaintext prompts, credentials or copied live session environment.
- Keep the foreground checks in `commands/crew.ts` and `runtime/codex/native-crew.ts`. Give the coordinator a separate typed caller with a restricted dispatch surface. Never set a synthetic native ID, pass a stored controller token as proof of an active chat or rely on the default Claude adapter. Bind each host explicitly to the verified installation. Keep existing workers on their assigned revision.
- A delegated action must still match the active run, machine, repository, scope, owner, package, writer rules and latest board. Verify before admission, after placement, at send and before retirement. Use the same controller serialization as foreground work. Check state **and** delegation revision because pause and resume can retain a controller token. Pause, handoff, stop and transfer invalidate the old grant before another send. A late receipt may settle its own attempt only.
- Closing a chat or an ordinary model turn does not revoke a valid run. Explicit stop disables further scheduling. A user pause permits observation and verified close-out of existing work only. Resume issues a fresh delegation after normal checks. Preserve unverified work on any authority mismatch. If delegation is unsupported, expose the existing foreground workflow without leaving two schedulers active.

**Acceptance boundary.** The original turn must have finished before the first worker hands off. A second real, eligible worker must start exactly once with no further overseer model request. No held provider response, synthetic heartbeat, background user input or change to the active-root requirement counts. Demonstrate refusal on a stale grant with the same fixtures.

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

A quiet change stays inside the coordinator. Escalate new decisions, approvals or conflicts once per relevant revision via the original host. Use the existing foreground wait when active. A disconnected owner retains a visible pending reason. No fabricated user message, cross-crew broadcast or approval. Confirm actual delivery on each host before claiming automatic notification.

## 3. One fair queue

Keep the machine limit of six and existing per-run caps. Count independent executions and unresolved launches. Babysitters keep their separate capacity. Reuse `crew/managed-run-capacity.ts`, `ordinary-recovery.ts` and `reservations.ts`. Distinguish a verified free place from the retained target and internal slot ID.

1. Ask ordinary selection for an eligible candidate independently of machine fullness. Verify local room using the actual count. A held plan, paused run, empty candidate set or own cap confers no queue position. Do not infer demand from a printed refusal or an empty preview.
2. Serialize requests in the machine directory using the shared capacity decision. Each eligible run has one record with generation, controller and delegation revisions, unique monotonically ordered position and requested work reference. Repeated ticks preserve position. Simultaneous arrivals follow successful serialized insertion. Independent work cannot take an offered place. A matching pickup reuses the existing reservation.
3. Under the same lock reconcile prior offers with committed attempts. Subtract occupied places and outstanding **unused** offers once. Offer up to that many places to distinct eligible runs in order. An offer has an ID, recipient, run revisions, deadline and intended attempt identity. Save it before notifying only that recipient. Do not hold the lock while waiting for the model, a socket reply or another controller.
4. Recheck controller, plan, local cap and target at redemption. Link an offer to one durable starting reservation before placement or dispatch. Use the launch key to reconcile an interruption between the writes. A matching reservation consumes its offer even if acknowledgement was lost. A crew with remaining demand rejoins at the tail. When no competing waiter exists, preserve ordinary parallel filling.
5. Withdraw paused, superseded and ineligible requests. Give an unresponsive recipient a bounded offer window measured by an injectable monotonic clock. Invalidate unused offers from a prior clock lifetime. Recheck deadlines even without further events. Never expire an assignment, uncertain send or claim on that basis. Resume enters at the back after revalidation.

Cover automatic picks, targeted work, continuation, independent execution, same-phase relaunch and the separate execution-resume path. An active steer consumes no extra place. Preserve lock order from run control to machine admission to repository transaction. Never acquire another run's controller while holding the machine lock. Revalidate any outside observation under that lock.

## 4. Routine scheduling and escalation

Use a single scheduling decision path for interactive and delegated calls. Let the scheduler return typed outcomes before rendering the existing command text. Distinguish work started, work reconciled, waiting for capacity, waiting for a prerequisite, decision needed, observation unavailable and complete. Scope every action to the current run. A routine pass may observe, verify handoffs, retire proven assignments under existing policy, schedule eligible execution and reconcile an exact prior operation. Workers retain normal responsibility for code, claims and publication.

Keep judgment with the overseer. Route unclear overlap, plan repair, changed scope, ambiguous ownership, held review and release decisions to the existing owner. Preserve the existing PR workflow and already authorized automatic steps. The coordinator acquires no new right to answer a gate, take over, merge, deploy, release or interrupt a worker. Use the same release-hold checks as foreground scheduling. Revalidate before effects even if a notice arrived just after a pick.

Run one scheduling pass per run at a time. A foreground tick and a coordinator wake must converge on the same reservations. Keep independent work moving during a blocked observation without claiming complete capacity evidence. An empty roster is a waiting condition until the existing completion checks prove otherwise.

## 5. Interruption and compatibility

Persist the smallest missing facts alongside existing receipts. Use exclusive creation and conditional replacement. Reuse the original assignment, machine membership and launch records. No global append-only event log. A restart must read run state, authority, queue, reservations, claims, pending sends, current board and actual host history before new effects. Rebuild subscriptions from these facts.

| Interruption | Required result |
|---|---|
| Startup dies before confirmation | No child may act on a late reply. A normal retry selects one confirmed process. |
| Offer issued but unused | Recover the same turn, or pass it on after verified loss of eligibility or expiry. |
| Reservation written before send | Reconcile the exact reservation. Release only proven unsent work under the existing recovery rules. |
| Send may have happened | Keep it charged until verified. No second assignment, free slot or forced shutdown based on silence. |
| Resume lock acquired or removed mid-update | Use #120 message and process evidence. Recover an exact completed transition idempotently. Never delete another writer's lock or rely on age. |
| Coordinator or owner disappears | Re-establish one owner through the normal lifecycle. Preserve questions, worktrees, partial commits, holds and claims. Keep visible uncertainty if authority cannot be established. |

The active lifetime needs a bounded restart path independent of another model request. Test a supervised child with a user-scoped lifecycle owner and bounded restart after failure. No always-on service. If all local processes die, use the next legitimate host entry to recover and report the gap. Never promise a signal can restart a dead machine. A permanent refusal or crash loop needs one actionable report.

Older builds can ignore new queue metadata or discount an obsolete stopped-worker snapshot. Keep new records separate from strict readers. Verify compatible admission across participants before enabling competing automatic starts. Retain safe legacy operation where possible. Do not rely on the presence of a lock after a resume has finished. Reconcile old jobs under their original authority and avoid forcing a global reset. Rollback stops new delegated work before reverting to foreground scheduling.

## 6. Shared observation and measurement

Share one in-flight origin advertisement only within a verified repository, remote and access context. Filter per-run facts independently. Share compatible roster and listener work per host. Never reuse a caller identity or approval across actions. Track useful wakes, coalesced hints, fallback checks, admissions, worker starts, unresolved attempts, wait position and last confirmed progress. Keep successful conversations quiet. Do not collect raw prompts, private paths, credentials or transcripts.

Compare matched quiet and busy runs, using the same build inputs, host versions, hardware and controller counts. Include failures. Record sample sizes, median, p95 and worst time from signal to verification and from offer to actual start. Count checks, launches and model requests separately. Include cold startup, idle resource use and shutdown. The five-crew baseline was 455 roster samples and 155 remote checks in 30 simulated minutes. With one origin and aligned schedules, 31 advertisements is a comparison target, never a guarantee across unrelated repositories. Reject lost work, duplicate launches, a seventh execution, unjustified wakes or hidden failures regardless of speed.
