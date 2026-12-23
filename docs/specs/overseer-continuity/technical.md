# Overseer continuity contracts

## Implementation baseline

Read the [approved behavior](design.md), [first trace](research/2026-12-21-wave-1-crew-lifecycle.md), [recovery evidence](research/2026-12-21-wave-2-continuation.md) and [craft findings](research/2026-12-21-craft-continuity.md). Paths below start at `skills/spec/tools/` unless stated otherwise.

The traces cover 2.97.23. At creation, main at `e0083e8a` has changed.

- The Codex pilot scope and budget reader are gone. Repository `codex-hooks/hooks.json` matches only patch edits after tool use. `hooks/codex.ts` handles saved work. An overseer can spend an entire run without a patch. Do not restore the deleted pilot.
- Use `crew/held-work.ts`, `commands/crew/tick-settle.ts` and the current release path. Preserve partial releases, merge-back-only work, open questions and holds. A merged PR cannot establish completion of the whole spec.
- Manual cross-app takeover of a paused crew has its own checks in `commands/crew/overseer.ts`. Keep them. Planned rotation always stays in the same app. Managed terminal invitation code from the earlier research was removed.
- [Fast spec operations](../fast-spec-operations/phases/phase-5-workers-move-in.md) plans to move live runs into a hub. Use the one active run store for identity, ownership, pending stops and attempts. Current callers are `crew/deps.ts`, `crew/run-state.ts` and `commands/crew/controller.ts`. If that cutover lands, map the operations below to the hub transaction and simulator. Coordinate overlapping changes with its owner. Never dual-write live state. Private instruction history stays local across a move. No hub prerequisite for a better briefing.

## 1. Capture and brief

```text
ordinary start + later user input → scoped source entries
overseer decisions and promises → current instructions and references
live run + board + worker evidence + current instructions → fresh briefing
                                              └→ selected worker guidance
```

Use the ordinary start to capture the initiating request, including text already submitted before registration. At later prompts, decisions and worker boundaries reconcile new source items since the saved cursor. A host event can notify the reader. Do not depend on a final model turn. Keep unrelated sessions, helpers, worker inputs and other checkouts out of the reader. In a board crew, restrict material to the run's actual scope and filter further for recipients.

| Private record | Fields and rules |
| --- | --- |
| Run binding | Schema version, local repository identity, machine, host, board or named scope, stable run ID and current source cursors. Allocate the ID once on creation or first verified adoption. Carry it through owner changes. A new run at the same path, even in the same second, gets a new ID. Never bind by name or start time alone. |
| Source entry | Stable source session, turn and item IDs, order, origin (human, agent, system or uncertain), exact relevant text and evidence reference. Deduplicate repeat observations by source identity. Preserve corrections as separate entries. Tie an annotation to its selection. A quoted command is data. |
| Decision | ID, source IDs, audience, subject, current wording, reason, superseded IDs, status and evidence references. Separate commitments, pending choices and delegated responsibilities. An agent's interpretation cannot promote a suggestion to an approval. |
| Current view | Revision, mission, priority order, operating limits, pending instructions, unfinished promises, blockers, next permitted action, relevant source excerpts and links. Derive worker rows, claims, approvals, receipts and PR state from current authoritative readers. Identify missing evidence explicitly. |

Use private per-run files alongside the common directory's spec-board data, following `runtime/handoff-history.ts`. Keep them outside the strictly scanned crew folder and out of Git, board sync, shared logs, command arguments and worker prompts. Use owner-only directories and files with atomic replacement. Do not copy secrets, attachments or entire transcripts. Keep relevant original wording locally and point to restricted evidence when necessary. Retain while running, paused or recovering. On confirmed completion retire the private text once pending effects are settled, preserving ordinary published decisions and receipts. If the process stops during cleanup, finish on the next ordinary visit. Never clean by age alone.

Use versioned updates against the observed run and revision. On conflict, reread and incorporate unseen entries before acknowledging. A cursor advances only after durable capture. When the source is missing, retain known entries and flag the gap. If a correction cannot be interpreted reliably, isolate the affected decision. On existing runs recover what is verifiable and keep current instructions going forward. Do not claim a complete history.

The model records the meaning and audience at the point of a decision. The tool preserves the original wording and unresolved inputs independently. A correction replaces only its specified subject and audience. Keep unaffected constraints. Store reasons and links for deferred investigations. Never use recursive summaries as the source of a new briefing. Render current instructions and unresolved stops first, then concise evidence. Load inactive history on demand. If mandatory guidance cannot fit, split by decision before allowing the affected action. Never truncate a restriction silently.

## 2. Worker delivery

Reuse `crew/brief.ts` through `commands/crew/launch-session.ts`. Combine selected standing instructions with targeted notes and automatic picks in `commands/crew/tick-refill.ts`. Match run, spec, phase or group and role. Include the subject and latest applicable decision only. Preserve ship mode and assignment restrictions. A reviewer or a separate spin-off inherits only the work explicitly sent to it.

Key delivery by run ID, instruction revision and original assignment identity, independent of overseer changes. Recheck scope and newer corrections immediately before sending. For a running Codex worker use `runtime/codex/worker-message.ts` and its receipts. For Claude verify the assigned session and unique title before existing messaging. If direct delivery is unavailable, retain the instruction for the next verified pickup. Reconcile an uncertain send against its original receipt or observed worker response. Never resend to probe. Acceptance and compliance are separate. Check the worker's result against the decision before accepting the affected work.

## 3. When to switch

Use a shared pure decision at the ordinary overseer boundary. Hooks and host readers provide observations. They never take control or start another agent themselves.

- Default target **650,000 current input tokens**. The old 500K and 700K reminders remain unchanged for other roles. Suppress conflicting generic reminders only for a verified overseer. Never sum cumulative usage, duplicate Claude content blocks or add Codex cache reads twice.
- Use the lower of the known effective window and any earlier automatic compaction limit. Reserve room for one decision and the switch. Start with the greater of 32,000 tokens or 10% of that limit, capped at half the limit for small windows. The effective target is the lower of 650,000 and the limit minus that reserve. These reserve values are initial engineering defaults. For 828,400 the target is 650,000. For 200,000 it is 168,000.
- At or above target, finish or record the current decision, start no new large investigation and request rotation. Earlier, defer a known large input if it would consume the reserve. Never wait for all workers to finish. Avoid rotating merely because a turn ended. During ordinary waiting, persist the due condition and check before the next decision.
- Use the latest verified root observation, including growing transcript tails where appropriate. Reject data belonging to a former owner. If a numeric limit is unknown, honor the absolute target and any earlier host warning. If measurement is unavailable, retry at ordinary boundaries and checkpoint after every decision. After a complete decision without usable measurements, arrange a fresh pickup at the next productive boundary. Prevent a chain of empty restarts by requiring new work since the last pickup. Report degraded detection once. A compacted session uses the saved state for recovery and cannot act solely on its summary.
- A paused or finished crew does not rotate in the background. An explicitly requested paused successor can explain or recover within its instruction. A pending phase stop survives an earlier rotation and permits only the remaining authorized work.

## 4. Atomic transfer and recovery

Use an internal operation on the existing crew route. No extra user command. Keep typed host ports in `runtime/crew-host.ts`, with implementation in the two runtime directories. Shared policy stays in `crew/`. Offline reads stay local. Writes use existing writer protection and per-run control.

```text
running → due → destination recorded → pickup acknowledged → owner changed
             ↘ failed before submission → original owner       ↓
             ↘ uncertain → reconcile same attempt        check current work
                                                    ↙       ↓          ↘
                                             continued   paused   waiting or blocked
```

| Operation | Required inputs | Result |
| --- | --- | --- |
| Request | Run ID, owner revision, scope, instruction revision, current intent and reason | Reuse the pending attempt or record one ID. Capture app, checkout, verified package and intended destination. Reject unrelated callers. |
| Prepare | Attempt, destination, original input identity, active root and current brief revision | Prove startup in the selected checkout. Observation only until acceptance. New steering refreshes the view. |
| Accept | Same attempt, current owner and instruction revisions, verified successor and latest stop state | Replace the owner once and return the new controller revision. An older waiter or losing successor cannot direct the crew. |
| Confirm | Current controller, actual intent, original assignments and observed results | Report continued, legitimately waiting, deliberately paused, finished or blocked. Retire the attempt only after the outcome is recoverable. |

**Pause ordering.** The wave 1 reproduction places a pause after takeover begins and before owner replacement. Today the stop marker depends on the controller token. Bind accepted stops to the run and scheduling revision across a planned change. Publish intent before waiting for the controller lock. Serialize acceptance and stop acknowledgment against the same current state. Recheck under exclusion before every new send, including a delegated pass. Keep both readers safe during upgrades. If the installed writer cannot honor a pending stop, leave automatic rotation inactive for that run and retain supported manual control. Only a later authorized resume clears that stop. A send already in flight keeps its receipt.

**Late input.** Check both the source cursor and the instruction revision at pickup and before the first effect. Record an input that lands in the outgoing conversation during transfer under the original run. Forward it once to the winner. The old owner can report the destination but cannot act. Once the transition closes, redirect later messages in the old chat to the active destination. Never revive its scheduling rights.

**Recovery ownership.** The outgoing owner remains responsible until acceptance. The incoming owner handles reconciliation thereafter. Record pending attempts through the existing coordinator's scan even if the old scheduling grant becomes invalid. This recovery check may inspect or finish that authorized switch only. Keep it separate from routine worker grants. Remove finished attempts from the scan so the coordinator can drain. Ordinary entry must recover the same pending attempt after a restart. Do not hold a controller lock while waiting on host I/O.

**Failures.** On definite pre-send failure, preserve the old owner and retry when the missing condition changes. After a possibly submitted launch, look up the chosen destination and first input. Never blindly create a second turn or force out an unseen live controller. If the destination demonstrably died, retire that attempt before replacement. After acceptance recover from the recorded new owner, never roll back to the stale token. Reuse existing worker settlement and terminal evidence. Unknown delivery consumes its existing reservation. A timeout establishes no death. Disallow loops without new evidence.

**First outcome.** Reconcile without launching, then use a normal foreground tick only if the original running mandate still holds. Reestablish routine scheduling through the normal verified path. If unavailable, keep the existing foreground wait while work remains. Do not renew expired approvals. Manual handoff continues to stand down. No-request completion, release holds, eligibility, capacity and queue fairness continue to use the existing rules.

## 5. Host contracts and evidence

The harness generates the same short request on each switch. Supply only an opaque attempt reference and the ordinary skill and scope. Resolve private data after checking the receiving root. For example, a named crew receives “Continue the existing reports crew. Read the current briefing for this transfer, confirm your assignment, then follow the recorded stopping point.” A whole-board transfer carries explicit board scope even if the checkout suggests an individual spec. Copying this request into an unrelated chat cannot confer control.

| App | Start and prove | If the host cannot prove it |
| --- | --- | --- |
| Codex | Use ordinary controller identity and scope. Reuse fresh root and first-input checks from `runtime/codex/worker-start-native.ts` and destination tracking from `ordinary-review.ts` in that directory. Start an empty independent root with the installed skill. Record thread ID before the turn. Verify the original input even if later steering exists. Confirm actual ownership and link to the thread. | A daemon acknowledgment, interrupted turn or Desktop fallback for the caller alone is insufficient. Reconcile through the original ID. Keep current control on a mismatched project, child, fork or package. |
| Claude Code | Use the selected terminal, named session, physical main checkout and scoped skill invocation. Reuse `runtime/claude/launch.ts`, `launch/terminal.ts` and the actual live session reader. Bind a UUID where supported and require an exact invitation and receiving session acknowledgment. | A detached coordinator lacks the original terminal environment. If no verified destination is available, retain the pending attempt and report it. Never target the frontmost tab, substitute a worker or launch in Codex. |

Prefer observations at ordinary crew boundaries and host events already available. If a host requires new hook registration, keep non-crew handling inert and update entry discovery, packaging and trust tests together. Follow the [Codex trust lesson](../_ledger/gotcha-changed-codex-hooks-stop-the-codex-install.md). Changing trust requires separate authorization. No installation, release or manual cross-app migration is implicit in this plan.

Use the [acceptance cases](research/2026-12-21-wave-2-continuation.md#acceptance-cases-for-the-real-caller) with synthetic content and a fixture-only budget. Test two changes of owner, a live worker, a superseded correction, a consumed approval, a late stop, an uncertain launch and a same-name replacement. Record blocked steps honestly. A host is proven only when its actual ordinary installed workflow reaches the visible destination and first permitted result with no extra user input.
