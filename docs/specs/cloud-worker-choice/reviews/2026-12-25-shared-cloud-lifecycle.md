---
date: 2026-12-25
spec-phase-at-review: 1 Refactor Claude Cloud behind the shared worker interface
agents: [principal-engineer, integration-architect, adversarial-tester, code-quality-reviewer, prior-art-reviewer]
slug: shared-cloud-lifecycle
---

# Review of the shared cloud lifecycle

*Source of record. Do not edit. The review applies actionable findings to the spec and ledger.*

## Summary

**Fix then proceed.** Keep one crew lifecycle. Claude proves the current branch and message contract first. Codex adds native transport and evidence. The greatest risk is losing the user's choice between calls, especially after a refusal, an interrupted send or a change of crew.

The live board at v2 matched published main `712f0f6a`. All 20 tasks were open, with no assignments, approval changes, cross-spec waits or release blockers. Phase 1 is ready after review. Release A contains 1 → 1a → 2. Release B follows with 3. The trial belongs in 1a, despite the earlier research order. The related workflow-context work can move the instructions, so locate the live guide again at implementation. No task, outcome, dependency or PR change is needed.

Installed 2.108.2 review. Four independent council seats completed first. Five independent specialists then read the council corrections. All five returned fix-then-proceed. Three helper slots limited concurrency. No missing reports or refusals. References below are relative to `skills/spec/tools/` unless qualified. Verified means the code or caller supports the risk. The examples used isolated inputs, never a live provider.

## Forks put to the user

None. No graduation candidates. The agreed order, provider choice, permission boundaries and two releases stand.

## Resolved by the synthesizer

- Compose cloud operations per worker. Keep the existing registry, action gate, branch reader, picker and wait loop.
- Use typed project-wide attempt history for failed destinations. The council-stage question proposal failed the change-of-crew check.
- Preserve explicit moves independently of refill count. Distinguish disabling refills from cancelling a move in the conversation.
- Protect each release at the first incompatible write. Retain the existing account selection and validate its continuity with injected profiles.

## Findings

### 1. Compose only when the worker is known

**High · consensus · verified · simplicity and DX council.** `runtime/worker-host.ts:140–162` demands full hosts up front. `runtime/claude/cloud-host.ts:51–64` supplies stubs that `crew/cloud-observer.ts:21–33` replaces. Register native operations and bind the common observer at `crew/worker-ports.ts:90–103`. Missing sight yields unknown. Preserve the direct end-proof and local rotation callers. Share only the repeated admission and launch operation across `commands/crew/launch-worker.ts:94–101`, `launch-in-cloud.ts:27–45` and `crew/actions/tick.ts:61–80`.

### 2. Save identity before waiting for acceptance

**High · consensus · verified · simplicity and flight council.** `crew/actions/start-session.ts:8–15` awaits a final result. A crash while waiting loses an earlier receipt. Persist it on the original uncertain row using the existing gate (`core/run-action.ts:38–51`, `crew/actions/launch.ts:63–74`). Read it independently before releasing the scripted stream. No second issue or overwrite after takeover.

### 3. Keep approval waits visible and recoverable

**High · consensus · verified · flight council, principal, integration, adversarial, prior art.** A controlled `find` returned absent at 15 minutes with the launcher still present (`crew/cloud-observer.ts:25,52–56`). `crew/rules/cloud-times.ts:64–84` also drives silence and repeated deadline news. A pending cloud message hides needs in `commands/crew/tick-crew.ts:200–212`. In isolation `crew/tick-step.ts:15–16` suggested local Claude attach for a synthetic cloud ID.

Persist approval transitions for the owned turn, including after initial acceptance and resume. Feed `HostReading.waitingFor`, `needOf`, `workerFacts` and the existing watch. Compare `runtime/codex/worker-status.ts:59` and `runtime/claude/snapshot.ts:74–81`. Wake once per change without suppressing stop deadlines. Require trial evidence before relying on detached observation.

### 4. Yield on busy and retain the same answer

**High · unique-insight · verified · flight council.** A bounded fake returned busy. One `carryAll` pass issued message 1 three times before the probe stopped it. Each step creates a fresh `tell` (`crew/actions/talk-to-cloud.ts:65–85`, `message.ts:74–78`, `crew/rules/cloud-step.ts:58–62`). Save the pending number and yield. Verify later progress without a push using the existing unanswered-work wake-up (`crew/watch-crew.ts:73`).

### 5. Confirm the actual answer

**High · consensus · verified · integration and adversarial.** A definite refusal cannot make an acknowledgment eligible. In a controlled report, stop 2 cleared parked answer 1 even though the message formatter explicitly allowed skipping 1 (`crew/message-text.ts:50–55`, `crew/rules/cloud-report.ts:44–53,85–89`). Preserve the first boundary where delivery was possible, keep cumulative evidence only across valid deliveries and carry unconfirmed words through `leaveQuestion` and handover. Include an impossible acknowledgment between busy and retry.

### 6. Close the owning crew’s question

**High · unique-insight · verified · adversarial.** In a disposable hub with two questions numbered 1, `cloudWorkersFor` selected A’s overdue worker for B. Running `handOver` with real question storage left A’s question open and closed B’s. `commands/crew/cloud-ports.ts:144–149,165–167` reads by worker run and closes by tick run. Use the owner for every mutation. Keep notification routing separate.

### 7. Authorize cloud continuation explicitly

**High · unique-insight · verified · principal.** `../cloud-worker.md:119–121` ends the parked turn. `crew/actions/talk-to-cloud.ts:65–68` sends with resume false, defined as running-only in `runtime/worker-host.ts:105–110`. Changing every send to resume changes the authorization in `crew/rules/worker-life.ts:34–41`. The shared action must authorize continuation of occupied work and preserve local semantics. Cover idle, paused, leaving and released rows.

### 8. Keep a failed destination across crews

**High · consensus · verified · simplicity, DX and operator council, all five specialists.** Setup can fail at `commands/crew/launch-worker.ts:77–88` before a row exists. Both issued and unissued withdrawals chose local in a `stayAfter` and `placeFor` probe. Zero cloud count bypasses placement entirely (`commands/crew/crew-board.ts:126–145`). Record a typed, non-occupying failure for valid eligible work. Reuse project history, `lastOn`, shared eligibility and transactional admission. Keep unrelated work moving. Test another crew, a stale pick, a failed retry, explicit return and completion.

### 9. Preserve the profile when work moves

**High · consensus · verified · operator and DX council.** `crew/launch-ports.ts:55` stamps the Claude home. `commands/crew/start-crew.ts:73–79` can replace the overseer home, and `background-ticks.ts:41–44,79–80` restores that home. Bind the selected profile to standing requests, moves and workers. Exercise a different home on takeover, including usage, refill and reply. Never infer verified account identity from a path.

### 10. Make cancellation reach an admitted move

**High · consensus · verified · operator council and adversarial.** `commands/crew/other-place.ts:27–36` routes a newly admitted cloud worker to return, but `leave-cloud-worker.ts:21–26` refuses a starting worker. Bind cancellation to the saved move and unissued attempt under the same transaction. Race placement against cancellation. If issue wins, follow the existing return flow.

### 11. Let a requested move run with both automatic limits at zero

**Medium · consensus · verified · integration and quality.** An isolated `movesNow` selected one move. The actual tick consumed zero choices because `startsAtOnce` returned zero (`crew/rules/crews.ts:194–196`, `crew/actions/tick.ts:61–80`). Allow the explicit move through the normal consumer and admission checks. No unrelated starts.

### 12. Share the initial placement calculation

**Medium · unique-insight · verified · quality.** `commands/crew/preview-crew.ts:104–125` uses all free cloud places while `crew-board.ts:126–140` subtracts explicit moves. Share move selection, room and first choices. Keep refresh, launch and fallback iteration in dispatch. Compare unchanged inputs with one explicit move using the last opening.

### 13. Protect release B from an open release A coordinator

**High · consensus · verified design risk · principal and prior art.** Release A knows two hosts but cannot fill Codex automatically. Checking new requests alone leaves its count-based picker active. Use the existing writer capability check for the first incompatible B policy, including a positive count with no worker. Check before quota work, inside the transaction and on damaged-file recovery (`hub/schema.ts:3–11`, `hub/change.ts:205–214`, `hub/open.ts:74–98`, `commands/crew/crew-board.ts:128–135`). No claim that these future binaries were run.

### 14. Read status once at the outer command

**Medium · unique-insight · verified · quality.** `commands/crew/show-crew.ts:45–46,86–100` calls `seenNow` for started cloud workers before `cloudLine` reads again. Skip redundant cloud observation or reuse the same snapshot. Extend `tests/cloud-worker-claims.test.ts:93–110` with changing readings. Keep fresh reads for later decisions.

### 15. Reuse independent fixtures and correct obsolete expectations

**Medium · consensus · verified · quality and review lead.** `tests/cloud-launch.git.test.ts:75–109,135–166` shares setup and a live checkout across tests. Keep a self-contained Git journey for ownership and late pushes. Put the decision matrix in `tests/crew-in-hub.ts`. Update fallback assertions in `tests/cloud-filling.test.ts:74–81` and `tests/simulator/cloud-launch.test.ts:36–66` where they contradict the new assignment rule. Preserve cleanup, independent overflow and no-setup checks.

## Rejected or unverified

- **Superseded · verified.** A question for a rejected destination would be keyed by run and text. Any answer clears it. `crew/crew-facts.ts:20–40`, `crew/run-notes.ts:63–70,95–101` and `crew/rules/starting.ts:15–20` show why a new crew misses it. Use finding 8. Extending ordinary questions to have routing semantics adds a second owner.
- **Operator suggestion · verified distinction.** Automatically cancelling every explicit move on a zero refill count conflicts with the saved one-off choice in the design. Report remaining moves. Honor an instruction to cancel them through finding 10.
- **Unverified provider capabilities.** Late approval visibility, disconnect behavior, native interruption and environment access remain trial questions. No live trial, implementation or cloud credentials were used. The verified gaps above concern the local contracts and callers.
