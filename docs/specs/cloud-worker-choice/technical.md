# One crew, two cloud providers

Start with [the behavior](design.md), [current callers](research/2026-12-25-wave-1-where-cloud-means-claude.md), [Codex 0.180.0 evidence](research/2026-12-25-wave-2-codex-turns-and-recovery.md) and [file and fixture map](research/2026-12-25-craft-cloud-hosts-and-tests.md). All paths below are relative to `skills/spec/tools/` unless qualified.

## The boundary

```text
overseer request
  -> one destination rule -> saved request / delayed move
  -> targeted launch or automatic picker -> same admission and send gate
  -> worker-ports selects one registered WorkerHost
       local                           cloud
       existing local host             one composed cloud host
                                       | shared observer and report parser
                                       | selected native operations (Claude or Codex)
  -> existing tick -> carry commits -> credit tasks -> answer or finish
```

**The crew decides what happens next. A host performs one operation and reports what it knows.** Keep `runtime/worker-host.ts` as the only worker interface. Extend `HostKey` to `RuntimeId | "claude-cloud" | "codex-cloud"`. `RuntimeId` remains the two apps. Use the existing exhaustive registry, `crew/host-traits.ts` and `crew/worker-ports.ts`. The cloud keys share branch-based liveness. A local Codex daemon observation cannot settle a cloud claim.

| Concern | Single owner | Provider-specific fact or action |
|---|---|---|
| Destination, eligibility, retry, admission, limits | Existing crew rules and commands | Which provider was asked for and whether it is available |
| Assignment | `crew/cloud-brief.ts` and one packaged `../cloud-worker.md` | Remote check, working folder, session ID and attribution |
| Launch and messages | `runtime/worker-host.ts` methods and `runtime/gated-send.ts` | Start, send or interrupt using the provider's native client |
| Finding a launch, liveness, message confirmation | One `crew/cloud-observer.ts` and `crew/rules/cloud-report.ts` | Validate a native session reference and supply provider evidence |
| Questions, silence, return, late commits | Existing `crew/actions/` and `crew/rules/` | Report busy, declined, unknown or confirmed results |
| Display and quota | Existing crew renderers and capacity rules | Verified link or ID, human name and available quota facts |

Keep native commands and format parsing under `runtime/{claude,codex}/`. Route through `commands/crew/worker-hosts.ts`. Reuse the host trait table for static facts. Expose native facts via the existing host when it needs I/O. Do not create another host hierarchy, dispatch loop, persistent queue or board. Shared code must have no Claude-only strings, commands, ID coercion or quota assumptions for a generic cloud request. Keep the existing local host behavior intact.

## Preparing a cloud lane

Both named and automatic launches use the same branch preparation before provider dispatch. The [launch decision](ledger/decision-cloud-launch-base.md) describes which commit the assignment uses and how a retry keeps its work. This applies to lanes of a shared spec branch. A group that ships alone keeps its own base.

## Shared behavior before Codex

**Phase 1 owns the common behavior.** Use the existing Claude implementation as the first consumer. Run the same contract cases against Codex in phase 1a. Expose that choice in phase 2. PR A shipped phase 1 separately. Phase 1a and phase 2 share PR D.

### Compose once

- Phase 1 uses one exhaustive `WorkerHosts` registry. Local entries are complete hosts. Cloud entries supply `CloudNative` operations, provider instructions, identity conversion, references and usage facts. In `crew/worker-ports.ts`, `hostIn` binds the profile and composes a full `WorkerHost` even without a branch reader. Missing sight means unknown branch evidence. Local rotation still uses the complete local host directly.
- The observer supplies branch-based `find`, `list`, `findSend` and `lastWords` for both clouds. A provider decodes native evidence. Separate “a push proves activity” from “this session can be contacted.” Use one verified native address for messages and targeted interruptions. `knownWorker` can return a synthetic cloud claim ID. Never hand that ID to a provider as a native session.
- `admitAndLaunch` in `crew/actions/tick.ts` runs the transactional admission check and starts the action only on admission. The automatic picker can handle a refusal synchronously and retain a waiting crew's queue position. Named cloud starts still precheck before raising the writer minimum and release failed claims immediately. Placement, claims and branch preparation stay with `crewWorkers` and `cloudLaunch`.
- Keep `runAction`, `workerRow` and `sendThrough`. In 1a forward an optional receipt callback through `startSession` to `start`. On the first verified ID, advance the current uncertain row through the same action gate with a no-op issue. Advance the launcher's saved snapshot too. A failed conditional save stops stale writes and cannot authorize another launch. A final `StartOutcome` alone arrives too late. Keep `StartFate` for settlement and rotation unchanged where possible. No provider process holds the hub transaction open.
- Read the selected provider's quota facts at the host boundary. Keep admission thresholds and silence decisions in shared rules. One session reference formatter feeds launch, status and failed-start messages. The app and location resolve to one registered key. Storing another independent provider on the same worker risks contradictory routing.

### Regressions to reproduce

These observations used injected inputs at `2764c935`. Each test should drive a real caller with controlled I/O. Keep only coverage that exercises a distinct failure.

| Input and observed behavior | Required result and owner |
|---|---|
| Only message 1 was issued. A parked question followed by `Spec-Ack: 9` made lookup return found, changed the state to working and suppressed the answer. | In `crew/rules/cloud-report.ts`, validate a positive safe integer against what this attempt could have received. Ignore and report impossible evidence. Never clamp 9 to 1. Both `readPushed` and `carry-cloud.ts` must use the same validated result. An old invalid 9 cannot become valid when 9 is eventually issued. Test against the original pre-send evidence, including an unreadable boundary, a valid earlier confirmation, a same-number retry and a later genuine acknowledgment. |
| The cloud client refused a stop message as busy. Repeating the request sent nothing more and the five-minute deadline handed work back without a native stop. | In `askToLeave` preserve the deadline and saved wish. Distinguish temporary busy from manual-only delivery in `tell-workers.ts` and `message-worker.ts`. Never route a busy cloud thread to local Claude SendMessage. Keep the answer pending through `tell` and `passOnAnswer`. Report whether the remote turn actually ended, protect late pushes and avoid duplicate dispatch. |
| A status line read the branch three times and its commits twice. A failed read produced both “working” and “nothing pushed.” | In `crew/cloud-standing.ts` derive the whole line from one observation and show unknown with the reason on failure. Do not turn an unreadable confirmation into zero. Tie the send decision to the same observation, refreshing evidence after a wait or a changed row. Preserve fresh reads before consequential actions. |
| A synthetic uncertain start with a partial receipt lost it in `startSession`. | In phase 1a simulate loss after the ID and before turn acceptance. Reconcile the original launch once. A stale client must never overwrite another attempt. |
| A stored Codex worker with cloud metadata selected Claude. The existing structural test allows this conditional. | In phase 2 drive named launches and moves through the actual command, then both refill paths in phase 3. Assert actual provider calls, zero wrong-provider I/O and unchanged local behavior using throwing fakes in synchronous, asynchronous and streaming boundaries. |

Use the same validated acknowledgment evidence for observation, carry and handover. Reuse `SendAttempt.boundary` and the launch branch. The number is reserved once. Its delivery boundary is the last known tip before the first attempt that could have delivered. A definite busy refusal establishes no such boundary. Ignore even a matching acknowledgment pushed during that gap. Preserve the boundary across uncertain retries. Unknown history keeps the answer pending. Validate cumulative confirmations only across messages that could have arrived. A later stop can skip an answer, so its acknowledgment alone cannot prove that answer arrived. Carry the unconfirmed words into the handoff.

On busy, save the pending number and any eligible boundary, then return `wait` to `carryAll`. Returning `next` can create another `tell` immediately. Reuse the unanswered-work wake-up in `tick-crew.ts` and `crew/watch-crew.ts` when no push is expected. Keep uncertainty on the lookup path. In `cloud-ports.ts` read and close a question by the worker's run and number, even when another crew settles an overdue stop. A missing owner cannot authorize a mutation on the ticking crew.

The common action decides whether a message can continue an occupied cloud assignment in a new turn. A parked answer or requested continuation can do so under the running overseer's authority. Recheck ownership, pause and stop at issue. A stop may request a save on an active turn. Never restart idle work just to stop it. Preserve running-only steering, local `resume` and the ban on reviving a closed cloud worker. Expose this intent in the existing message contract. The adapter translates it to the native call.

## Request contract

These options are for the agent running the existing commands. The user speaks normally.

```text
crew launch execute <spec> <phase> --cloud [--cloud-provider claude|codex]
crew start [--spec <spec>] [--cloud | --cloud-workers <n>] [--cloud-provider claude|codex]
```

Retain all existing options. Reject unsupported values, repeated conflicting choices, a provider without a cloud request, a provider with zero slots, and cloud babysitting before changing state. A fresh uncapped or positive cloud request uses its explicit provider or `appOf` on the authenticated directing session at request time. No destination is derived from the worker's claim, a coordinator process or prose in a note. Preserve normal local calls, including returning a running cloud phase.

1. Use one pure resolver at request entry in `launch-worker.ts` and `start-crew.ts`. The picker in `crew-board.ts` consumes a saved choice. A delayed move wins for its own phase. An automatic pick consumes the saved standing choice. A new one-off request takes its own choice. No cloud request means the local path.
2. A standing change replaces the limit, profile and provider together. `--cloud` starts every eligible phase as it becomes ready. `--cloud-workers <n>` sets an explicit cap. Omitted fields preserve the current policy on continuation. Zero disables automatic starts. A new provider affects future work only. A move saves its own resolved provider with the existing notes. Preserve its choice on retry. Cancel by the existing local command.
3. Verify the current choice, claim, run and capacity again at the existing pre-send boundary. If changed before issue, release only the unissued attempt and reselect. After issue, track that original worker even if the policy changes. Never redirect a follow-up to a new provider.
4. Count occupied workers from both providers toward one cap. Reserve pending moves against that cap. A recovery probe and usage refresh belong to the selected profile. A delayed move to another destination leaves the probe available.

For a move, carry the source worker ID with its saved choice. The existing local command must reach that move even after admission. In the hub transaction cancel the matching move and invalidate any unissued start. Recheck both at the action gate. If cancellation wins, clean up only that attempt's claim and unused branch even when placement finishes late. If issue wins, use the issued-worker return path. Check this race through `changePlace` and `leaveCloud`.

An explicit move can run with both automatic counts at zero. Ensure `startsAtOnce` allows the tick to consume it while normal admission still blocks unrelated starts. Share the initial move picks, remaining room and first placement calculation between `preview-crew.ts` and `crew-board.ts`. Keep preview read-only. Quota refresh, fallback iteration, admission and issue stay with dispatch.

## Storage and recovery

| Existing record | Change |
|---|---|
| `CrewRun.cloudRefill` | Save host, home and a positive limit or `uncapped` together in nullable `runs.cloud_refill`. Clear `cloud_workers` on a bound request. A legacy positive count alone retains Claude. Zero clears the binding and stops automatic starts. Include the full policy in the saved look. |
| `Worker.moveToCloud` | Save provider and selected profile beside the notes. Carry them through `closedWork`, `movesNow`, `afterMove` and the pick into launch. Preserve on retry, including a retry from another app. |
| Worker with a cloud object | Set existing `host` to the resolved app. Use cloud presence plus host to select the exhaustive key. Keep native thread/session in cloud session evidence. Retain the original session binding and launch profile across retries. |
| Uncertain launch | Save the native receipt under the worker’s cloud evidence as it arrives. The synthetic claim and launch branch remain stable. |

Use the existing hub change transaction and column migration. Recognize legacy count-only requests and note-only moves explicitly when upgrading or copying old rows. They retain Claude. Validate new writes as complete pairs. `asRow` drops nulls, so distinguish legacy data at the storage boundary before normalization. Keep a known new request with missing or invalid evidence blocked. Never infer the cloud from `appOf(claim.sessionId)`. A cloud claim without its worker proves occupancy only. Display “Cloud · provider unknown”. Keep explicit release available without claiming a provider stop.

Use the existing minimum writer at each incompatible transition. PR D uses writer 5 for named assignments and moves because writer 4 understands note baselines but only routes to Claude. PR B requires writer 6 when it first persists a bound standing request, even before a worker exists. Make the change with the protected write. Test a stale open connection at both transitions, including the pre-refresh path and transactional send. Recover the required minimum from surviving worker, move and run records after metadata loss. A rejected setup check alone raises no minimum. Preserve ordinary compatible reads and restart guidance. Keep Git claims and board formats unchanged.

Named launches persist the worker's host and `cloud.profile.home`. Moves store `moveToCloud.destination` with the provider and home. At admission the profile also carries the move's source worker ID. The crew checks that move again before issue. An eligible request refused before placement uses `closing.declined` with `stoodDown`. This compatibility record keeps the phase held across crew changes without a synthetic session.

## Native operations and outcomes

Phase 1a records the verified UUID in `cloud.session` and a client attempt key in `cloud.turn`. The key survives acknowledgment and changes on every new submission. `cloud.waitingFor` names the verified reference. Resolution sets `cloud.resolvedAt` so that the next observation gives work a fresh window without extending an explicit stop. The attached client can interrupt only its own turn. See [trial limits and the activation condition](ledger/decision-codex-cloud-turns.md).

- **Claude.** Keep the tested terminal invocation, Auto mode, account home, native ID normalization, links and usage throttling in the Claude integration. Preserve its current fallback to a validated Claude session trailer where applicable. Use a provider-specific readiness check only for the selected host.
- **Codex.** Implement `runtime/codex/cloud-host.ts` as a peer to `runtime/claude/cloud-host.ts`. Start with `codex exec --cloud --json [--env <saved-id>] -` and the brief on stdin. Resume with `codex exec resume --cloud --json <uuid> -` and a numbered message. Resume keeps that thread's environment. Do not pass local permission flags or attach a local skill. Match the user's configured account and the repository. Preserve the selected home across detached ticks without copying credentials, session variables or personal IDs to tracked files.
- **Profile.** Bind the selected provider’s home and any explicit environment at request time. Pass that binding to placement, usage and follow-ups. `launch-ports.ts` currently stamps the Claude home for every host with folders. Restore the chosen binding per launch in detached ticks, independent of the coordinator’s own environment. A missing bound profile blocks that operation. A path alone proves no account identity.
- **Environment.** Reuse `cloud.ready` for project prerequisites. Honor the selected account's existing matching environment. With no explicit saved ID, probe the CLI's project selection during the trial. Confirm the expected repository and unique branch before writes. If discovery is ambiguous or the wrong project is selected, report the mismatch. Use a private project/account binding only if the trial proves native selection insufficient. Never substitute a different provider or silently drop a specified environment.
- **Process lifetime.** Inject streaming I/O at the Codex host boundary. Decode complete JSON events across byte boundaries, bound retained diagnostics and omit prompts and credentials. Existing runners either wait for exit or kill on first match. The trial determines whether the client can disconnect after acceptance. If attachment is necessary, isolate it in `runtime/codex/cloud-turn.ts` with ownership tied to this launch and turn. A separate entry is justified only by that evidence. Follow the [packaging rules](research/2026-12-25-craft-cloud-hosts-and-tests.md). Do not hold a transaction or a coordinator tick open for the turn.
- **Capability gaps.** A provider declining a send while busy leaves the same answer pending for the shared tick. Use a typed busy result if existing outcomes cannot express a definite temporary refusal. No adapter schedules retries. An interactive provider approval is distinct from a branch question. Surface the provider reference. No auto-approval bypass.

```text
prepared -> gate saves uncertain -> issue exactly once
  definite rejection before acceptance -> withdrawn with reason
  ID only / disconnect / ambiguous error -> keep original attempt, reconcile
  accepted turn -> started -> branch arrival -> progress or parked
  parked -> answer pending -> accepted -> numbered commit acknowledgment
  final tip -> land -> tick -> handoff and release
  stop or return -> request save -> carry last safe tip -> retire or resume here
```

While the launcher may still issue, `find` must respect `launcherExited`. Persist a verified provider approval wait and surface its reference. While that wait is outstanding, suppress silence-based absence, nudges and replacement even after the normal arrival deadline. A newly landed parked question supersedes a stale approval wait.

For [named Codex launches and moves](ledger/decision-quiet-codex-worker-asks-the-person.md), silence never proves a failed start or a lost message, even without a thread receipt. Keep the same worker, claim and pending message. The wait wakes after 20 quiet minutes. The crew reports the current quiet period once with the verified thread link when available. A new push, send or approval resolution starts a fresh window. Explicit stop deadlines and the worker's own handoff still apply. Claude Cloud retains its existing arrival, nudge and closure windows.

Project the owned turn's approval state into `HostReading.waitingFor` and the existing worker needs, tick, status and wait paths. Show the provider reference even during uncertain launch, pending reply or unknown branch state. Never suggest local attach for a cloud claim. Include observed approval changes in the saved look and wake the coordinator on entry and resolution without a branch push. The CLI can miss a later approval after disconnect. A quiet notice makes no claim about its cause.

A CLI thread ID precedes turn submission. Keep it on uncertainty. A turn ending does not finish a phase. Use only verified native identity for follow-ups. A conflicting branch trailer cannot redirect an existing binding. Use existing observation windows and leases for late starts, unanswered messages and silence. A lost answer requires lookup before retry with the same number. Retain late commits on the launch branch. Do not claim remote cancellation from local cleanup, client exit or signal delivery. A targeted interrupt must refer to the owned turn. Prefer the existing cooperative save and return when work would be lost.

## No silent rerouting

In PR D distinguish invalid requests and competing work (unchanged) from a valid, eligible named assignment whose destination fails. Check eligibility before recording a restriction. Preserve a running local worker or pending move. When a failed request has no worker, record a non-occupying attempt in existing project history using the same work key and typed destination, profile and failure reason. Keep it free of slots, session, claim, branch and provider calls. No question or new queue. A hold must survive a board crew giving way to a spec crew.

Use the existing stopped-work protection for compatibility when a setup failure must block old pickers without raising the writer minimum. A bare withdrawal is invisible to their `latestOnPhases`. Distinguish a never-started assignment from a real handoff so recovery requires no prior folder, progress penalty or invented session. Verify this through the old picker. Do not treat a routine answer as permission to reroute.

After admission, derive the restriction from the latest relevant attempt, including withdrawals that `latestOnPhases` normally skips. Reuse `closedWork` and check it in `tick-selection.ts` before both picker paths. `stayAfter` prefers local work on failure and is bypassed at zero cloud count. Recheck `lastOn`, the destination and ownership at admission and before issue. Only a deliberate retry or return can supersede a held assignment on successful admission. Refusal retains it. Completion retires it. Preserve independent overflow. A stale policy reselect before issue is distinct from a failed provider launch.

Scope dead-machine cooldown and quota to the affected destination. Use the bound profile in `renewLimit`, `roomInCloud`, `isResting` and tick summaries. Preserve Claude's distinct fill and silence thresholds. A Codex-only cloud request never triggers Claude usage refresh, a Claude link or a Claude fallback. Continue observing unrelated active workers.

## Acceptance through the real callers

**Review test for the architecture.** Trace a parked question from both clouds. The paths should join at the same observer, persist the same question, schedule the same numbered answer and release through the same handoff. Only the native call, evidence decoding and reference rendering may differ. Reject a second state machine, parallel retry timers or a provider switch in every action. A shared abstraction must remove a specific duplication or enforce an observable difference.

Use the same host contract cases for both clouds. Include gate refusal with zero I/O, ambiguous acceptance, duplicate prevention, lost answer, final work and unconfirmed stop. Add provider-specific transcript tests only for genuine differences. Use the existing simulator and hub fixtures for the routing matrix, takeover, equal-count changes, competing claims, old rows and damage. Test both foreground and detached passes. Keep real providers out of automated tests. Trial evidence belongs with its phase. A passing mock or isolated CLI invocation cannot establish a functioning crew.
