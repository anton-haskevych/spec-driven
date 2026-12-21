---
date: 2026-12-20
spec-phase-at-review: 1 Keep a run moving after the reply
agents: [principal-engineer, integration-architect, adversarial-tester, code-quality-reviewer, prior-art-reviewer]
slug: delegated-scheduling
---

# Review of delegated crew scheduling

*Immutable record. The review applies accepted findings to the spec and ledger.*

## Summary

**Fix then proceed.** Keep one coordinator, the ordinary scheduler and one machine queue. A worker can finish after the last model reply. The harder case is a successor that never received its first assignment. The crew must both honor a pause and recover that place. Give each pass a verifiable end, and distinguish an unused offer, a proven non-send and a possible send.

All four council seats reported before the five specialists. All five specialists recommended corrections within the design. Three delegate slots were available. This review covers board plan v1, 30 open tasks, and source at `4d2d09c8`. Paths below start at `skills/spec/tools/` unless stated otherwise. The installed review package was 2.97.21. Evidence about proposed behavior is an acceptance requirement, not a claim that the feature exists.

At review entry the machine reported zero free places, three available locally and review pending. No competing claim or blocking dependency on this spec. The active fast-reliable-commands phase 4 diff concerned doctor selection and tests. No overlap requiring a new dependency. Preserve A alone, B and C in parallel after verified A, then D, E and F on the integration branch. No graduating project lesson.

## Forks put to the user

None. The corrections preserve the approved brief, six places, ordinary entry, authority boundaries, outcomes and delivery order. No release or takeover was requested.

## Resolved by the synthesizer

- Store a versioned grant in the run and revoke it atomically with state changes. A sibling file adds another write and breaks strict readers.
- Keep timers responsive by giving blocking work a bounded, separately identifiable lifetime. Reuse existing writer protection, scheduling and receipts.
- Use the ordinary first scheduling decision to activate delegation after setup. Limit A to one successor across retries at existing crew limits.
- Reconcile proven non-sends separately from uncertain delivery. Advance expired unused offers to the next crew.
- Scope both host instructions and checks to what each release actually supports.

## Findings

### 1. Separate a pass from the coordinator lifetime

**High · verified · consensus · principal engineer, code quality, prior art.** `crew/wait-board.ts:46–48,70–73` and `pr/gh.ts:26–35` use synchronous reads through `core/run.ts:43–51`. `workspaces/interrupted-launch.ts:34–73` and `crew/launch-recovery.ts:59–74` depend on a launcher that can exit. A persistent launcher can block other timers and keep its own slot charged. Use a bounded, isolated ordinary pass with the existing writer lease. Verify another repository progresses while the first is blocked and a proved unsent attempt recovers with the coordinator alive.

### 2. Enroll an empty run

**High · verified · consensus · principal engineer, prior art.** `commands/crew/overseer.ts:54–79` saves a run. `commands/crew/readiness.ts:30–47` only projects membership. Actual enrollment happens in `crew/background-admission.ts:63–68`. Reuse `localEnrollment` and `prepareMachine` before granting authority. A second repository starting with no worker must be discoverable after restart.

### 3. Recover the interrupted write as well as the lock

**High · verified · consensus · reliability council, principal engineer, integration, adversarial, prior art.** `claims/atomic-file.ts:31–38,55–74` relies on cleanup. `crew/managed-run-capacity.ts:25–31` requires a readable index before locking. `crew/machine-index.ts:78–80,102–129` writes bindings, manifest and current revision separately. Preserve exact predecessor and intended state as in `crew/retirement.ts:74–96`. Recover only a proven interrupted transition. Interrupt the run, controller and reservation replacement locks too. Prove both the original run and a separate repository can act while live and unknown owners stay protected.

### 4. Keep grant and run state together

**High · verified · consensus · reliability council, prior art.** Strict checks in `runtime/writer-state.ts:50–76` and `crew/machine-participants.ts:72–81` reject extra files. Ordinary inventory is more permissive. Follow `crew/wait-state.ts:9–19` with a dedicated section and one conditional replacement. `crew/run-state.ts:102–106` omits state from the token. Rotate delegation independently and exclude incompatible control writers.

### 5. Make a pause survive contention

**High · verified · unique-insight · adversarial.** `commands/crew/controller.ts:15–31`, `pause.ts:19–30` and `tick.ts:87–106` conflate a busy lock with displaced control. Give an authenticated pending stop priority at the next send boundary and recheck actual ownership. Exercise one pause during a blocked board read and one genuine transfer.

### 6. Complete setup and restore saved work before refill

**High · verified · consensus · integration, adversarial, code quality.** `skills/spec/oversee-crew.md:103–111,123–126,284` applies decisions after start and targets stood-down work on resume. `commands/crew/tick-refill.ts:224–225,264–270` sends empty notes and skips those rows. Enable automatic selection only after the normal setup, priority target and first decision, including a verified empty wait. Assert the actual checkout and first brief in a race with a fresh lane.

### 7. Scope effects before loading and recovering

**High · verified · unique-insight · integration.** `commands/crew/tick-ports.ts:26–34` calls a loader that can sync PRs before filtering in `tick.ts:101–116`. Use `board/load.ts:83–89,182–185`'s observation path. `crew/launch-recovery.ts:37–45` may release an independent preparation before checking the run. Restrict delegated recovery to matching work. Keep verified shared accounting in `crew/ordinary-recovery.ts:50–84` separate. Assert foreign records stay intact.

### 8. Recover a saved root that never got a turn

**High · verified · consensus · adversarial, integration.** `runtime/codex/native-crew.ts:154–180` saves the thread before the final guarded send. `crew/launch-recovery.ts:18–23,50–61` excludes it from unsent cleanup. `runtime/codex/worker-start-native.ts:159–163` requires a turn. Record definitive pre-submission evidence and verify the same attempt, work and owner before recovery. Extend `tests/crew-launch-receipt.test.ts:68–80` through successful resume. A lost response stays charged.

### 9. Limit the attempt across all fallback picks

**High · verified · consensus · simplicity council, code quality.** `commands/crew/launch-session.ts:44–49,178–192` can return only text on uncertainty. `commands/crew/tick-refill.ts:210–230` can advance the iterator after that result. Reuse the pass from A, distinguish cancellation from possible delivery and reserve the allowance before sending. Race a foreground tick and a second eligible candidate on retry. Preserve ordinary fallback on proven cancellation (`tests/crew-edit-wait.test.ts:142–157`).

### 10. Link each offer to the exact start or resume

**High · verified · consensus · simplicity and reliability councils.** `crew/reservations.ts:50–64` creates a key inside the transaction. `runtime/codex/worker-message-receipt.ts:49–78` resumes the same assignment with a separate sender. Bind a new launch key before saving the offer or match exact resume evidence. On expiry discard only the unused turn and requeue at the tail after fresh validation. Demonstrate two expired winners ahead of a responsive crew.

### 11. Acknowledge the facts that informed selection

**High · verified · unique-insight · simplicity council.** `commands/crew/tick-refill.ts:65–83` selects before `crew/wait-project.ts:45–60` resamples claims. A later release could become the baseline without ever reaching selection. Carry the evaluated versions forward. Drop the intervening hint and verify the fallback.

### 12. Preserve decisions through transfer

**Medium · verified · unique-insight · operator council.** `commands/crew/tick-refill.ts:87–92` separates gates and routine questions. `commands/crew/controller.ts:34–62` checks the acting controller. Keep question resolution separate from notification. Verify the new owner sees an unresolved item once and a displaced owner cannot answer it.

### 13. Ship usable guidance and a realistic proof with A

**Medium · verified · consensus · operator and developer experience councils.** `skills/spec/native-entry.md:150` and `skills/spec/oversee-crew.md:61–66,136–140` require ongoing waits. `playbook/settings.ts:60` defaults to three execution slots. Explain the verified one-successor limit immediately and show when automatic starts are off. Keep the one-slot reproduction and exercise ordinary defaults. `tests/crew-overseer-command.git.test.ts:4` invokes a scripted socket and a Claude tripwire in `tests/crew-ordinary-git.ts:73–80`. Require separate isolated host evidence.

### 14. Scope release checks

**Medium · verified · unique-insight · operator council.** The original `pr-opening.md:5–17` listed the final trial beside A's proof despite B and C waiting on A. `skills/spec/execute.md:175–177` uses this checklist. Label each candidate's checks and leave integration pending when opening A.

## Evidence and limits

Bun 1.5.0 passed 55 existing tests across 12 files covering control, admission, receipts, follow-up, wait, resume, enrollment, readiness and refill. Additional disposable probes used existing project fixtures.

- Pausing and resuming restored identical run bytes and token. A single pause during a blocked tick reported changed control and the fake launch port was called once after the read completed.
- An exited child left the ordinary lock unavailable. With no lock present, a simulated new membership manifest paired with its previous revision also refused registration.
- Extending the transfer fixture with the current controller token produced two unconfirmed ticks and an ineligible retry. Only thread creation was sent. The ordinary lost-reply control reconciled.

## Rejected or unverified

No unsupported finding drove a change. These are source checks and isolated reproductions. No production incident, real-host recovery or end-to-end coordinator performance was inferred. The separate-file mitigation is superseded by finding 4. A broad refactor based on the size of the refill file is unnecessary. Extract only the decision needed by both callers. Keep full scheduling outcomes in D and automatic restart in E.
