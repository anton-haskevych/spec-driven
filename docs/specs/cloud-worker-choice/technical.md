# One crew, two cloud providers

Start with [the behavior](design.md), [current callers](research/2026-12-25-wave-1-where-cloud-means-claude.md), [Codex 0.180.0 evidence](research/2026-12-25-wave-2-codex-turns-and-recovery.md) and [file and fixture map](research/2026-12-25-craft-cloud-hosts-and-tests.md). All paths below are relative to `skills/spec/tools/` unless qualified.

## The boundary

```text
overseer request
  -> one destination rule -> saved request / delayed move
  -> targeted launch or automatic picker -> same admission and send gate
  -> worker-ports selects one registered WorkerHost
       local                           cloud
       existing local host             observedCloud over the selected host
                                       | Claude CLI or Codex CLI
                                       | one branch observer and report parser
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

## Request contract

These options are for the agent running the existing commands. The user speaks normally.

```text
crew launch execute <spec> <phase> --cloud [--cloud-provider claude|codex]
crew start [--spec <spec>] --cloud-workers <n> [--cloud-provider claude|codex]
```

Retain all existing options. Reject unsupported values, repeated conflicting choices, a provider without a cloud request, a provider with zero slots, and cloud babysitting before changing state. A fresh positive cloud request uses its explicit provider or `appOf` on the authenticated directing session at request time. No destination is derived from the worker's claim, a coordinator process or prose in a note. Preserve normal local calls, including returning a running cloud phase.

1. Use one pure resolver in the existing crew rules. Both `launch-worker.ts` and `crew-board.ts` consume its resolved choice. A delayed move wins for its own phase. An automatic pick consumes the saved standing choice. A new one-off request takes its own choice. No cloud request means the local path.
2. A standing change replaces the count and provider together. Omitted fields preserve the current policy on continuation. Zero disables automatic starts. A new provider affects future work only. A move saves its own resolved provider with the existing notes. Preserve its choice on retry. Cancel by the existing local command.
3. Verify the current choice, claim, run and capacity again at the existing pre-send boundary. If changed before issue, release only the unissued attempt and reselect. After issue, track that original worker even if the policy changes. Never redirect a follow-up to a new provider.
4. Until release B, positive requests resolving to Codex automatic fill must fail before changing the crew, including implicit defaults in Codex. Claude refills remain usable from either app. Continue legacy policies when no new request was made.

## Storage and recovery

| Existing record | Change |
|---|---|
| `CrewRun.cloudWorkers` | Pair with optional `cloudProvider: RuntimeId` in nullable `runs.cloud_provider`. Preserve through store reads, partial updates, handoff, rotation, pause and last-look digest. |
| `Worker.moveToCloud` | Extend the existing object with `provider: RuntimeId` beside notes. Preserve through close and delayed pick. |
| Worker with a cloud object | Set existing `host` to the resolved app. Use cloud presence plus host to select the exhaustive key. Keep native thread/session in cloud session evidence. Retain the original session binding and launch profile across retries. |
| Partially acknowledged send | Extend the existing uncertain result and worker update with optional native receipt when learned after issue. Match the current worker and attempt before saving. The original synthetic claim, launch branch and send number remain stable. |

Use the existing hub change transaction and column migration. Prior active cloud rows, moves and positive count-only requests remain Claude, even under Codex. Missing or malformed new provider evidence must never silently select Claude. Preserve the distinction between an absent old column and an invalid value. A cloud claim without a worker proves occupancy only. Display “Cloud · provider unknown” until reliable evidence returns. Keep explicit release available, without claiming a provider stop.

Advance the existing minimum writer beyond Claude-only writer 3 when first committing incompatible intent, before an older writer can send. Cover a future refill policy with no worker, a pending move and a named start. Check the transaction guard on an already open connection and recover the floor from surviving data when metadata is lost. Do not raise it for a rejected setup check. Preserve ordinary read access and existing restart guidance. No change to shared Git claim IDs or board formats.

## Native operations and outcomes

- **Claude.** Keep the tested terminal invocation, Auto mode, account home, native ID normalization, links and usage throttling in the Claude integration. Preserve its current fallback to a validated Claude session trailer where applicable. Use a provider-specific readiness check only for the selected host.
- **Codex.** Implement `runtime/codex/cloud-host.ts` as a peer to `runtime/claude/cloud-host.ts`. Start with `codex exec --cloud --json [--env <saved-id>] -` and the brief on stdin. Resume with `codex exec resume --cloud --json <uuid> -` and a numbered message. Resume keeps that thread's environment. Do not pass local permission flags or attach a local skill. Match the user's configured account and the repository. Preserve the selected home across detached ticks without copying credentials, session variables or personal IDs to tracked files.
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

A CLI thread ID precedes turn submission. Keep it on uncertainty. A turn ending does not finish a phase. Use only verified native identity for follow-ups. A conflicting branch trailer cannot redirect an existing binding. Use existing observation windows and leases for late starts, unanswered messages and silence. A lost answer requires lookup before retry with the same number. Retain late commits on the launch branch. Do not claim remote cancellation from local cleanup, client exit or signal delivery. A targeted interrupt must refer to the owned turn. Prefer the existing cooperative save and return when work would be lost.

## No silent rerouting

Use the existing placement history and held-work checks to keep a failed cloud assignment from being dispatched to a different provider by the next pass. A pre-admission refusal must not enqueue local replacement. Preserve an explicit move or hold when the phase is already scheduled. A refusal before a move leaves its original local worker intact. Continue independent work, normal local overflow and deliberate return. Scope dead-machine cooldown and quota to the affected destination. A Codex-only cloud request never triggers Claude usage refresh, a Claude link or a Claude fallback. Continue observing unrelated active workers.

## Acceptance through the real callers

**Review test for the architecture.** Trace a parked question from both clouds. The paths should join at the same observer, persist the same question, schedule the same numbered answer and release through the same handoff. Only the native call, evidence decoding and reference rendering may differ. Reject a second state machine, parallel retry timers or a provider switch in every action. A shared abstraction must remove a specific duplication or enforce an observable difference.

Use the same host contract cases for both clouds. Include gate refusal with zero I/O, ambiguous acceptance, duplicate prevention, lost answer, final work and unconfirmed stop. Add provider-specific transcript tests only for genuine differences. Use the existing simulator and hub fixtures for the routing matrix, takeover, equal-count changes, competing claims, old rows and damage. Test both foreground and detached passes. Keep real providers out of automated tests. Trial evidence belongs with its phase. A passing mock or isolated CLI invocation cannot establish a functioning crew.
