# Phase 1 · Start the competition directory overseer

**Goal:** Let the original named request reach the first eligible assignment on an existing mixed checkout.

**Outcome:** Start work on the competition calendar without cleaning up old runs or interrupting Claude Code. If another worker owns the work or all slots are occupied, explain what must wait.

**Files to touch:**
- `skills/spec/tools/runtime/codex/ordinary-crew.ts`
- `skills/spec/tools/crew/{deps,machine-participants,background-enrollment,background-capacity,machine-accounting}.ts`
- `skills/spec/tools/crew/{background-admission,managed-run-capacity,overseer}.ts`
- `skills/spec/tools/sessions/{agents,capacity-roster,live,proc-starts}.ts`
- `skills/spec/tools/claims/rules.ts`
- `skills/spec/tools/commands/{claim,launch}.ts`
- `skills/spec/tools/commands/crew/{overseer,launch-session,tick}.ts`
- `skills/spec/tools/runtime/codex/{native-crew,ordinary-work}.ts`
- `skills/spec/tools/crew/{worker-authority,reservations,reservations-document,machine-index,managed-tick-picks,pick}.ts`
- `skills/spec/tools/{runtime/claude/managed,runtime/session-presence,claims/snapshot-status,commands/crew/tick-close}.ts`
- `skills/spec/tools/tests/{crew-ordinary-git,crew-host.test,crew-shared-admission.test}.ts`
- `skills/spec/{native-entry,oversee-crew}.md`

## Implementation guidance

Start with the [five ordinary-entry cases](../research/2026-12-16-wave-3-compatibility.md#verified-through-the-installed-entry). Preserve the successful clean control. Include the same history on both hosts and check the first worker can take its claim. Follow [the counting decision](../technical.md#decision-for-old-claude-launches).

**Why the older workflow worked.** Before `b92f5c1f`, Claude used the current roster and read the relevant run by name. In a disposable comparison with the same fake roster and placement, the Claude path on 2.70.4 and 2.89.0 sent a simulated assignment despite an old page, boot note and unrelated launch. On 2.93.4 the lookup and start still succeeded, then shared admission refused before placement. Codex reaches the same broad reader earlier, during host refresh. Reproduce both stages. Do not bring back the race for the sixth slot.

Keep the change small. Remove incidental file validation, reuse the reservation decoder and count current jobs. Keep the existing owner and slot protections. The [claim probe](../research/2026-12-16-wave-2-ownership-and-slots.md) demonstrates why a failed process read cannot give Codex the right to replace a Claude owner.

**CRM regression example.** Build synthetic records for 38 unrelated historical entries. Against a complete supported inventory, 31 have no current job, three match done jobs, two match stopped jobs, one matches a blocked execution and one matches an uncertain execution. Those last two consume two slots even with missing worktrees. Include a live unrelated claim, scratch-only folder, no prior machine index and no prior directory run. Add a current job without a history row. Prove it counts too. In a separate case make the inventory incomplete and verify that no false absence or takeover occurs.

Extend the existing parallel fixture through the serial fixture’s worker pickup and claim. Repeat before pickup and check one send per target. Interrupt once before a reply and once after receipt but before the run write. Check the controller sees uncertainty, the target and slot stay held and an unrelated eligible assignment can proceed with spare capacity. Race a direct execution against a crew in both host orders. Check release through the original handoff.

With one free slot, put the held target first. A fresh tick must select a different free lane while its dependent waits for merge-back. Check no premature completion or final PR. Recover the original receipt through release when proved. Preserve an unproved send.

Extend existing cases at the cheapest boundary that exercises the failure.

- On both hosts cover independent selection without a named phase, take, next command and handoff. Verify a refused take, foreign checkout, unrelated PR claim and reuse of the released slot. Keep the Claude invocation trap on independent Codex calls too.
- Compare cold mixed use with existing membership that predates coverage. If passive evidence is needed, include a readable wrong home and an unidentified execution. Keep ownership checks strict even where counting is possible.
- Verify Claude controller replacement with a worker still out, normal close and refill. Protect unknown or changed owners. A reused short job ID must never read or stop someone else’s job.

## Deliverables

The tasks are on the board: `phase tick overseer-delivery 1 <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

Test fixture success and actual installed behavior separately. The [release checklist](../pr-opening.md) covers live acceptance after the candidate is available. Never wait for the release to finish the code needed to publish it. Do not invoke Claude from Codex, clean CRM state or change the competition plan to pass a test.
