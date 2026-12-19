---
---

# Phase 5 — Prepare independent workers together

**Goal:** Independent work starts together without losing a sibling or exceeding capacity.

**Outcome:** Independent work starts together without losing a sibling or exceeding capacity. Large effort and high risk around simultaneous starts.

**Files to touch:**
- `skills/spec/tools/commands/crew/tick-refill.ts`
- `skills/spec/tools/commands/crew/launch-session.ts`
- `skills/spec/tools/commands/crew/launch.ts`
- `skills/spec/tools/crew/background-admission.ts`
- `skills/spec/tools/crew/reservation-transaction.ts`
- `skills/spec/tools/crew/managed-run-capacity.ts`
- `skills/spec/tools/crew/ordinary-recovery.ts`
- `skills/spec/tools/crew/ordinary-capacity.ts`
- `skills/spec/tools/crew/run-state.ts`
- `skills/spec/tools/tests/crew-host.test.ts`
- `skills/spec/tools/tests/crew-pickup.test.ts`
- `skills/spec/tools/tests/crew-reservation-race.test.ts`
- `skills/spec/tools/trees/place-system.ts`
- `skills/spec/tools/trees/acquire.ts`
- `skills/spec/tools/runtime/claude/crew.ts`
- `skills/spec/tools/launch/background.ts`

## Implementation guidance

Pause a controlled subprocess behind the actual Git placement and Claude send adapters and delay a native Codex reply separately. Observe the fast sibling’s durable receipt before resuming the slow operation. An asynchronous fake placement alone cannot show this. Preserve the standalone background caller in `commands/launch.ts` and independent timeouts.

Build on the verified owner and preparation boundary. Use [parallel startup](../technical.md#parallel-startup). Keep one bounded set of independent jobs. Share no mutable report buffer between workers. Preserve stable selection order in output even when completion order differs.

Use two real lanes and pause the slow preparation. The other must enter work before the pause is lifted. Prove there are still six execution slots across repositories, including uncovered work and independent claims. Recheck publication and current ownership as each result commits. A batch is not a transaction on external hosts.

Read the [brief](../product-brief.md), [incident evidence](../research/2026-12-18-wave-1-crew-evidence.md) and [fixture map](../research/2026-12-18-craft-reuse.md). Use the current code and the [technical contract](../technical.md) to verify the relevant behavior. Work one board task at a time with a failing case, the smallest change and the project’s per-commit checks.

## Deliverables

The tasks are on the board: `phase tick fast-reliable-crews 5 <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

### Plan v5 and integration scope

Tasks 5.5 and 5.6 include both orders of the CRM status collision, card close, claims, progress, competing controllers, PR polling and implicit board writes. The old dispatcher held a marker across the whole command. Two ticks could each see the other’s marker while trying to reserve. Both then refused before the effect.

Reserve in priority order and prepare distinct lanes concurrently. Each preparation keeps its own recoverable identity. Release competing markers and the machine lock before waiting for admission. Retry only a refusal known to precede entry. Keep changed ownership, interrupted publication and unknown dispatch separate. The final comparison uses a new membership read and the original target scope. A sibling receipt can update the run while another host is pending. Confirm the controller and exact attempt again before sending or appending.

Group D owns stopped claim recovery. E integrates that path with active sibling receipts. During shutdown inspection the sibling can save its own receipt. It waits for the controller to finish retirement before appending to the latest run. A late receipt grants no authority to start another turn.

### Recovery at native entry

The 4.5 integration replay on e0bb9a26 left the stopped worker held when the assets read shared a shell command with other reads. D ran four commands and E ran five. The first turn now has a matching pending receipt created before dispatch and bound to the original input, session and checkout. The first admitted workflow command consumes it before acting. Recovery uses that evidence plus verified native shutdown, unchanged work and the absence of a claim. Shell wording, output and the worker’s explanation have no authority. A missing, replaced or consumed receipt cannot prove a pre-entry stop. Preserve old ambiguous rows. Group G owns how the skill path is supplied.

### Verification

- The original serial loop never reached the second placement while the first was paused. The ordinary tick now records a sibling before releasing a real Git post-checkout hook, an intercepted background subprocess or a delayed Codex thread reply. Both placement orders preserve the receipts and priority order. The fast capacity case fell from three participant reads to two. Mixed-host fixtures still admit one final execution in either order.
- The CRM replay uses independent async callers. It checks saved board changes, exact effect counts, two waiting controllers and the original marker after an interrupted publication. A bare Git origin checks the published claim and its release. The PR wait test pauses the clock, admits another launch and refuses the final log write on changed authority. The ready race refuses an external write after the writer floor changes.
- The ordinary Codex fixture uses the package entry, a local daemon fixture and a bare origin. It covers a stopped worker with and without the thread in the reservation, a later valid pickup, claims, publication, shutdown and successor release. Separate cases check a replaced receipt, an entered claim with a lost response, a changed input, a native file edit and a sibling reply during retirement.
- The installed 2.95.0 entry handled the assigned lane. Bun 1.5.0 ran the checks. The contributor lint gate initially failed at pickup-state.ts. This lane uses the exact fix from 170dd744 and verifies that cleanup still rejects a replacement lock. Claude Code was never invoked. Its adapter ran only with fixtures. No live mixed-host or installed candidate rollout is claimed.
