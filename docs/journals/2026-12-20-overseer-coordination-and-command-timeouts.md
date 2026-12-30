---
created: 2026-12-20T14:55:15-08:00
updated: 2026-12-30T02:16:48-08:00
status: done
area: [tools, sub-commands]
domain: [spec-workflow, runtime-integration]
scope: [bugfix, improvement]
specs: [overseers-never-stall, fast-reliable-commands]
---

# Overseer coordination and command timeouts

## Reconciled 2026-12-30

Checked against main at 2.137.0. Older entries below are history.

- **Fair slots across crews:** fixed. Shipped with `overseers-never-stall` (PRs #125 and #127, released by 2.97.23). Crews stand in one line and a free slot is offered to the next one (`crew/rules/slot-queue.ts`).
- **Communication guidance:** shipped in 2.97.21 (PR #118), then replaced. `oversee-crew.md` now says that overseers work independently and may write to each other whenever it helps (PR #199).
- **Slow and interrupted commands:** fixed by `fast-reliable-commands` (PRs #119 to #123). Lost answers from workers are looked up instead of sent again (PR #120). Saves go to this computer first since 2.102.0 (PR #145).
- **The 3-second version lookup:** still there, but only for talking to Codex's own server (`runtime/codex/daemon.ts`). The publishing code doesn't call it.
- **Checkout pruned during retirement:** fixed in 2.97.22 (PR #124).
- **PR status before a fix is pushed:** fixed in 2.97.10 (PR #107).
- **What made the original lookup slow:** never found.

## Starting Point

Anton saw an overseer interrupt another crew to negotiate an execution slot. He wants independent crews to make progress without unnecessary messages. He also saw a completed spec left local when a three-second version lookup failed. Repeated requests for permission to retry disrupted otherwise authorized work.

The two screenshots from December 20 show a cross-crew scheduling request and the interrupted publication of `ship-completed-phases`. The relevant facts are recorded here without embedding screenshots, private transcripts, customer records or credentials.

## Investigation Log

### 2026-12-20 14:55 - Investigation started

Retrospective of the December 20 discussion. Anton asked to preserve two separate streams of work and leave enough context for a fresh owner to handle smaller fixes without a third spec.

### 2026-12-20 14:58 - Finding | Capacity negotiation

One overseer requested an advance warning and a delay in the next refill. The recipient already planned no replacement and later sent a second update. Those messages did not change scheduling. A worker approaching handoff can still own its slot.

### 2026-12-20 14:58 - Decision | Keep the scope narrow

Anton said “However if we are talking about overseer messaging another overseer, that might create a real issue”. Keep normal communication inside a crew. Do not remove standing permission for useful agent-to-agent help.

### 2026-12-20 14:58 - Finding | Why the messages appeared

The procedure permits coordination when needed and directs a full crew to wait. It contains no mandate to negotiate. The wait can follow the crew's own workers, but admission does not promise that crew the next opening. A prose change alone cannot provide that guarantee.

### 2026-12-20 14:58 - Decision | FIFO across the machine

“I don't want one completed slot to activate all of them and then just create chaos (all of them trying to reclaim the same thing at the same time)”. One slot wakes one eligible waiter. A crew can rejoin at the back. The earlier fewer-workers-first proposal is superseded.

### 2026-12-20 14:58 - Finding | Local process timeout

The 13:37 publication failed inside CLI discovery, before the writer ran. A read-only replay reproduced a 6.318 s wait inside a runner with a 3 s deadline. None of the observations proves which internal operating system or CLI step stalled.

### 2026-12-20 14:58 - Direction | Remove avoidable work

“I want to understand why the timeout happens in the first place and how we can just optimize it not to have any timeouts”. Measure the stages separately. Keep identity and ownership fresh. A generic retry policy cannot substitute for understanding the slow operation.

### 2026-12-20 14:58 - Finding | Two very different failures

The later 15 s worker resume timeout occurred after a send attempt. Listener teardown overlapped the call. No new turn was visible in the last inspected history. Treat delivery as uncertain until reconciled. Avoid a blind resend.

### 2026-12-20 14:58 - Direction | Separate projects

The two seeds below are the next planning inputs. Crew fairness and slow command execution are separable. A communication instruction can ship as a small change without a third spec. No plugin implementation was requested in this handoff.

### 2026-12-20 14:58 - Adjacent report | Worker checkout missing

A crew reported losing a completed worktree between publication and retirement. I checked the 2.97.20 code path and advised the reporting and owning threads of the blocker. Evidence from their repository was reported, not independently replayed here.

### 2026-12-20 15:01 - Publication confirmed

Anton requested publication of the pending spec, both seeds and this journal. The original pinned entry published `ship-completed-phases` at `c74d6917`. Remote main matched, the close check passed and the planning session ended. The plan was not reapplied. Independent review is still pending.

## Operational Notes

### Handoff order

1. **Small instruction fix.** Use the language below during the next authorized plugin edit. This needs no new spec, messaging system or permission change.
2. **[Overseers never stall](../specs/overseers-never-stall/seed.md).** Continue the existing prep for card c2. Read the [new evidence](../specs/overseers-never-stall/research/2026-12-20-wave-0-machine-capacity.md), then reconcile the older unconfirmed brief and its investigation. Do not restore the rejected per-repository patch.
3. **[Fast, reliable commands](../specs/fast-reliable-commands/seed.md).** Start from the [waterfall and benchmark notes](../specs/fast-reliable-commands/research/2026-12-20-wave-0-command-waterfall.md) and [sanitized samples](../specs/fast-reliable-commands/research/2026-12-20-timings.json). The seed is ready for a product brief. Reuse the measurements. Investigate remaining gaps independently.

These streams need no new dependency on the partial PR feature. Neither seed is an approved implementation plan. Keep proposals distinguishable from shipped behavior and verify the version actually loaded on each host.

### Communication guidance

**Proposed shared instruction, ready to place in [oversee-crew.md](../../skills/spec/oversee-crew.md)**

> Work independently across crews. Contact another overseer when a concrete conflict, dependency, incident or requested handoff needs that person's decision, evidence or action. Say what is affected and what you need from them. Use the scheduler and shared state for routine capacity and progress. Skip courtesy announcements, “no impact” messages, slot negotiations and acknowledgements that change nothing. This rule applies only between overseers. Keep communicating with your own workers as needed.

**Where to apply it.** Put the rule once near the existing overseer responsibilities, before the controller and scheduling procedures. Amend the overlap paragraph at line 117 to distinguish a shared path from conflicting edits. Align the machine-full guidance around line 348 with the actual wait capability of the shipped release. Both hosts follow this guide through the native or shared entry. Check the active package, assigned brief and any project override for conflicting instructions before adding copies.

**What to remove.** Remove any unconditional direction to broadcast progress, ask another crew to leave a slot free or acknowledge routine capacity messages if it is found in a real launch prompt. No such blanket requirement was found in the shared guide. Keep permission to send necessary incident reports. Keep controller transfer, actual conflict handling, claim protection, corrections to a worker and explicitly requested follow-ups intact. Avoid global restrictions, new hooks and message-count quotas.

**Decision test.** What can this recipient do that the sender cannot already determine or accomplish safely from the board, scheduler, Git or its own workers? If no action or unique information is needed, continue without sending. When the answer is concrete, ask once with the minimum relevant facts.

| Situation | Expected response |
|---|---|
| A wants a third execution while the machine is full | Use the supported wait and capacity check. No message to B forecasting a vacancy or asking B to delay a refill. |
| A's worker checks the last box | Let the normal close-out prove release. Send no cross-crew “almost done” or “slot free” update. |
| Two code maps name the same CI file | Inspect the actual edits. Non-overlapping work in separate checkouts can continue under the existing placement rules. |
| Two workers plan incompatible edits to the same setting | Ask the responsible owner to settle ownership or ordering. State the exact shared change. Preserve both sets of work. |
| Another team is the only source of an incident receipt needed for recovery | Ask for that receipt. Return a verified blocker or actionable recommendation when requested. No status broadcast. |
| A worker needs clarification, a correction or a handoff from its own overseer | Ordinary in-crew communication continues unchanged. |
| Anton asks one agent to notify another | Deliver the requested information. Do not turn a message into approval for other actions. |

**Before FIFO is available.** Quiet coordination must not create silent starvation. The existing empty-crew wait can refuse if there is no recorded edit. Report an actual unsupported wait as a scheduling defect. Never invent a successful subscription, release someone else's slot, or have Anton manually relay routine messages. A real defect requiring another owner's intervention is still a valid exception.

**Check the result in context.** Replay the original no-impact case with independent tasks. Expect zero requests to other overseers, no extra confirmation and unchanged worker progress. Then introduce a real shared edit and ensure a targeted request is still possible. Test the effective instructions on both hosts. Avoid tests tied to exact prose. Verify fair selection separately with actual competing reservations.

### Command diagnosis and recovery

The controlled comparison retained the live caller check. Median preflight went from 111.87 ms to 48.47 ms in one experimental path and 6.24 ms when package inspection was already done in that process. These are separate preflight measurements, excluding startup, Git and business operations. The macOS native check used a private interface. Keep it experimental pending compatibility and failure tests.

Prioritize eliminating redundant discovery, batching per-file checks and measuring the true command boundary. Record timings for startup, package verification, spawn, first output, exit and stream drain, socket initialization, relevant reads, admission and remote effects. Capture the failing method and whether dispatch was possible. Redact prompts, command arguments containing customer data, environment variables and tokens. Keep successful operations quiet.

| What is known | Proposed recovery behavior |
|---|---|
| Failure before the operation could run | Re-establish the same valid caller and target, then continue the already authorized action when supported. A transient technical failure should not generate an approval prompt. |
| An operation could already have reached GitHub, Git or a worker | Read back the exact original request and outcome. Preserve evidence and ownership. Retry only after proving no effect or using the existing idempotent route. |
| Explicit denial, user pause, changed owner or incompatible package | Respect it. A timeout policy must never convert an authority problem into permission. |
| Repeated failure at one stage | Surface the specific component, elapsed time, work preserved and remaining blocker. Continue independent work within scope. |

This is proposed behavior. The installed skill's stop rules still apply until an authorized change is shipped. Separate Bun test deadlines from native entry timeouts. A worker-cleanup test exceeded five seconds in the full run and passed in isolation. The final spec gate passed 5,213 tests with a 30-second per-test limit. That proves the suite passed in that run, not that the original timeout is fixed.

### Publication state at handoff

**Resolved at 2026-12-20 15:01.** The following is the original incident state. The spec is now on main. No publication retry is due for `c74d6917`.

The separate [ship-completed-phases spec](../specs/ship-completed-phases/CLAUDE.md) has an approved design and phase order. Four phases and 22 open tasks were verified on the shared board. The brief and five research files reached main through `ff8d1464` and `e3e2c678`. The local document commit `c74d6917` was ahead of remote main at the last check. The first publication stopped during native discovery. A screenshot showing an unanswered prompt was not authorization to retry.

Recheck actual refs, controller and publication state before proceeding. Preserve unrelated dirty files. Do not recreate the plan, publish other work with it, or claim independent review, implementation or release. The seeds and journal belong to this later local handoff. Never rely on them being included in the earlier commit.

## Adjacent Findings

### Pruned checkout during retirement

The reporting crew described a completed execution with integrated code and documentation and no remaining claim. A reconciliation reported “close-out changed” and later “worker checkout changed”. Automatic removal was reported between those results. Check the original chronology before assigning blame to a release.

`skills/spec/tools/crew/close-out-run.ts:56–74` checks the checkout before considering verified handoff evidence. `crew/worker-progress.ts:102–109` requires the expected repository and checkout. `trees/prune-guard.ts:50–53` already checks reservations. Trace which writer saw which state between release, run-file update and cleanup. Do not assume the guard is absent.

Proposed investigation if authorized: use a disposable repository to interrupt retirement after publication, before and after reservation removal. Test an intact checkout, a proven pruned checkout and a substituted or dirty path. Reuse an exact recorded publication and shutdown proof if available. Preserve uncertain work. Never fabricate a checkout or erase a reservation to satisfy the check. This is distinct from a PR branch disappearing after merge.

### Numbered status before a fix push

The other crew reported a local PR fix ahead of its remote head. `runtime/codex/ordinary-crew.ts:99–104,198–205` checks numbered operations against the current checkout. Inspect the order of local fix, push and remote status. Never relax merge authorization or repeat an uncertain worker resume to solve a status mismatch.
