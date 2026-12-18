# Fast, reliable parallel crews

## The first outcome

Anton and his teammates should be able to start a spec, return in a fresh chat, and trust the answer to “What can move now?” The [brief](product-brief.md) names the failures. The [incident record](research/2026-12-18-wave-1-crew-evidence.md) shows why they needed human intervention. On December 18 Anton approved the design and eight-phase order below. Implementation and release remain separate.

> I want to prioritize removing all this unnecessary logic.

**Remove the vetoes first.** Count neither final messages nor words in a footer. Stop interpreting shell punctuation as a history of effects. Keep decisions, warnings and summaries available to people. Determine whether to advance from evidence about the work.

## How the overseer decides

```text
Ordinary request on Claude Code or Codex
  └─ Identify the current run, worker, assignment and checkout
      ├─ Observe activity and the actual work
      ├─ Check outstanding obligations and authority
      └─ Explain each conclusion with evidence
          ├─ Working or waiting       → keep the assignment and show the next event
          ├─ Stopped with work left  → retain progress and resume the right work
          ├─ Delivered but held      → resolve the specific hold
          ├─ Safe to retire          → retire once, then choose eligible work
          └─ Missing or conflicting  → investigate that fact, continue other lanes
```

[The decision matrix](research/2026-12-18-worker-evidence.md) is the behavioral contract. A finished task, a stopped worker, a published handoff, a reusable checkout and permission to ship answer different questions. An answer may be verified, contradicted, unknown or explicitly inapplicable. Show the most useful next action first and link to the supporting evidence. Keep all material blockers together. Do not ask the user to reconstruct a previous chat.

### What the user sees

| Situation | Example response | What happens |
|---|---|---|
| Same work, two final messages | **1a stopped. All four tasks are recorded.** The handoff is on branch A. I’m checking publication and ownership. | Check the same facts as for zero or one final message. |
| Publication restricted | **1a is complete on A. The handoff still needs publication.** I can’t merge to main under this assignment. 8b can continue. | Look for a later equivalent publication. Ask about a genuinely necessary write only if it lacks authorization. |
| Already delivered | **The handoff is already on main. I released A and started 2a.** | Report this only after both release and the new assignment are verified. |
| Interruption | **Two of four tasks are saved. The remaining work is in A.** I’ll resume from the last verified change. | Preserve edits and unresolved tests. A partial handoff does not complete the phase. |
| Failed preparation | **Phase 14 didn’t start. Its slot is free.** | Re-evaluate readiness without requiring cleanup from the user. |
| Lost launch acknowledgement | **I can’t yet confirm whether phase 14 started.** I’ll check the original request while the other workers continue. | Never send a duplicate just because a response was lost. |
| Wrong or stale owner | **This assignment changed hands.** I left the new owner’s work intact. | Discard the outdated decision before any effect. |

No report in this table is a required string. The earlier 1a example had 73 failures on an empty export. Explain the failing checks, their relevance to this assignment and what is still unknown. Never infer a green suite from four ticks.

### Changing overseers

1. A normal request to oversee the same spec locates the current run. A verified idle or closed owner can yield automatically. Follow a parked successor before deciding.
2. If the owner is working, identify it and keep it in control. If the host cannot see the owner, say “I can’t verify the previous overseer’s activity.” Do not call it live or dead.
3. “Take over this crew even if the other chat is open” is sufficient user direction. Resolve it against the observed run. Do not require a special phrase, code, second confirmation or message to the old chat. A request to leave the old chat untouched is binding.
4. Recover open decisions, prior commitments, denied or consumed permissions, progress, failed checks, outstanding questions and the next safe work. Include links and gaps. If asked to collect a handoff and retire the old chat, do that in the requested order when the host permits it. An unavailable chat cannot erase published evidence.
5. Transfer control once. Preserve running workers, caps, start time, queue, history, branch, parked state and review holds. Show which work continues. A displaced session may observe but cannot reclaim the run via a late tick. If an old installation can still act outside plugin control, disclose that specific risk before conflicting work.

### Parallel operation and short commands

When a Website Posts edit is paused, Lead Alerts can still launch a worker or undo a failed preparation. Reverse the order and the edit still finishes. Two requests for the same lane or the last machine slot have one winner. Independent work does not wait for an entire batch.

People keep their existing skill requests. Agents use the shortest invocation the loaded host supports, such as `spec crew tick competitions`. No shell setup, global installation, new background service or update check per command. Preserve the original scope and use the selected package even after an upgrade. For contributors, a useful warning names the changed file, the issue and the existing helper. Ordinary customer work remains silent.

## Decisions

| Decision | Chosen | Alternative considered | Reason |
|---|---|---|---|
| Completion | Share the ordinary evidence decision across check and tick. | Keep the existing parser with more exceptions. | New formatting variants must not change outcomes. |
| Continuation | Preserve explicit intent with the assignment and use current readiness. | Relaunch every unfinished phase or infer priority from a line. | An unfinished phase may be deliberately parked. |
| Pre-claim failure | Record the narrow pickup result where it occurs. | Parse the shell more thoroughly or trust an empty checkout. | A later refusal can follow an earlier take and release. |
| Retained claim | Recover the exact stopped assignment after proving delivery. | Force-delete by phase or require the old chat. | A replacement can own the same phase. |
| Ownership | One explicit start path, including idle succession and directed override. | Let every tick steal from an inactive owner. | Old controllers can wake. |
| Scheduling | Reserve scarce capacity briefly, prepare independent lanes concurrently, preserve every receipt. | Retry repository-wide locks or run the entire old loop concurrently. | Both leave avoidable conflicts around shared records. |
| Storage | Keep existing Git, run and reservation stores. Extend only missing facts. | Introduce a database, daemon or parallel log. | The primary failures are decision and ownership errors. |
| Reads and metrics | Reuse one observation and measure calls plus elapsed time. | Cache across commands or add permanent telemetry. | Ownership and publication can change between calls. |
| Distribution | Package a short entry with the selected release. Accept host-specific spelling. | Install a global shim or build an updater. | No extra setup, no silent switch of active work. |
| Prevention | Narrow structural checks plus targeted behavior tests and advisory hooks. | Ban all loops or require every user to install lint dependencies. | Correctness depends on actual independence and effects. |

## Delivery

Prefer phases 1, 2 and 3 whenever three slots are free. Phase 4 needs 1 and 3. Phase 5 needs 2 and 3. Start 6 and 7 with any spare capacity. Phase 8 follows 6. No rollout, performance target, command shortcut or new lint tool is a prerequisite for the incident fixes. See [branch guidance](pr-opening.md) and the live [progress record](progress.md).
