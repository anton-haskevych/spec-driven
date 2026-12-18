---
date: 2026-12-18
lens: implementation
slug: worker-evidence
brief: product-brief.md
---

# What can the overseer conclude?

*Decision examples for design, grounded in [wave 1](2026-12-18-wave-1-crew-evidence.md) and [wave 2](2026-12-18-wave-2-recovery-boundaries.md). The following behavior is proposed. It does not describe a new command, report format or approval step.*

## The answer a successor needed for Competition Directory

**1a · worker stopped · 4/4 tasks recorded · checkout A still held.** Branch A contains the handoff at `2009da1c79`. The worker could push there but could not merge into main. Its claim remains. The focused inventory checks passed. The wider database run reported 73 failures on an empty export. Check whether those failures affect a required gate. The earlier progress message and the final report agree on the publication hold.

**Next** — Check whether the documentation change is already present on main and whether the claim still belongs to this stopped worker. Keep 8b moving. No permission to merge follows from this handoff.

**After verification** — Replaying the documentation change against `e69ece4557` changed nothing. The overseer verified shutdown and retired the matching assignment with approval. 2a launched in A. This proves the transition to 2a, not successful completion of 2a or a fully green database suite.

## Separate facts that can change independently

For each decision, identify the repository, spec, phase, lane, attempt and current controller. Include the observed revision or time and a link to the underlying evidence. Record what is known, what contradicts it and what remains unknown. Mark an obligation inapplicable only when the project or assignment excludes it.

| Question | Strongest available evidence | What it cannot establish |
|---|---|---|
| Is this our attempt? | Run and launch key, assigned task, host, thread or job, original input and checkout. Follow an approved successor explicitly. | A matching title or directory alone does not identify an owner. |
| Can this worker still act? | Host activity, confirmed dispatch or cancellation, assigned turn, helpers, shutdown and any later input. | Silence, elapsed time, an unloaded chat or a final label cannot prove shutdown. |
| What work exists? | Current plan and task evidence, local edits, commit ancestry, published branch and actual artifacts. Include earlier work already present at launch. | A checked box cannot prove all checks passed. Prior work is not automatically this worker’s contribution. |
| Does the result meet the assignment? | Required checks and evidence for this revision, review decisions, exceptions, unresolved questions and scope changes. | Missing or stale results cannot be treated as passes. A failed optional check is not automatically a failed phase. |
| Has the handoff landed? | Relevant published tasks, lane or spec branch, required docs, outstanding changes, continuation and any remaining publication limits. | Pushing a branch does not by itself publish to main. Documentation equality grants no authority to write. |
| Can we reuse the lane? | Exact current local and remote claims, reservation, worktree contents and other writers. Confirm any release and re-read changed ownership. | A stopped worker may free machine capacity while its lane remains protected. |
| Can the next action run? | Current controller, new plan dependencies, priority, capacity, pending decisions, shipping policy and user approvals. | A free lane does not authorize merging, deploying or spending. |

## Action matrix

Evaluate the rows relevant to the action. Several can hold at once. Report all material blockers together. A failed read blocks only actions that depend on it. Never let a positive result in one column fill an unknown in another.

| Observation | Safe action now | What changes the answer |
|---|---|---|
| Wrong or replaced owner, stale attempt, or another controller took over | Keep the evidence. Stop directing this assignment. | Current ownership and attempt match again under valid authority. |
| Prepared but unsent, launcher still viable | Leave the preparation alone. | Confirm completion, or revoke the exact attempt so the old launcher cannot send or alter the replacement. |
| Preparation failed, no possible send, no outstanding effects | Cancel that preparation and return its slot. Keep any created tree. | Re-evaluate eligibility before starting again. |
| Send may have succeeded, identity or liveness unknown | Resolve the original receipt and host state. Avoid duplicate dispatch. | Adopt the matching worker, prove noncreation, or establish a verified stop. |
| Working or waiting for an answer | Keep ownership. Show the actual question or needed action. | Work resumes, ends or is deliberately transferred. |
| Stopped with partial work or a failed required check | Preserve the changes, failures and next useful task. A clean partial handoff can release for continuation without completing the phase. | Verify the handoff and authorize continuation on the same work. |
| Tasks recorded, required evidence missing or conflicting | Investigate only the gap. Name the failed read or inconsistent sources. | Evidence for the current work resolves it, or a decision is required. |
| Work verified, publication pending or local changes remain | Preserve the checkout. Check for an equivalent publication before requesting a write. | Actual delivery confirmed, or explicit authority to perform a necessary action. |
| Handoff verified, matching claim retained | Use the authorized release path for that exact attempt. A successor needs a supported recovery path. | Confirm both local and remote outcomes. Never clear a replacement claim. |
| Handoff and release verified, next phase blocked | Retire this assignment. Continue other eligible work. | Dependency, review, capacity or policy condition changes. |
| Handoff and release verified, next phase eligible | Schedule it once. If the reply is lost, inspect the same attempt. | Confirm the new assignment. Nothing here implies a PR or deployment approval. |

## How much context to show

Lead with the worker, progress, verified outcome, and next action. Under that, show unresolved facts, the exact evidence that would settle each one, who can resolve it, and what is free to continue. Keep links to the assignment, branch and commits, board entries, relevant check results, pending decisions and prior conversation. Retain user limits, rejected approaches and the last good step. If a source is inaccessible, name the gap. Treat conversation as useful context. No agent has to reproduce these headings or type a footer.

Gather existing evidence first. Inspect a transcript when it can explain an intent, warning or missing decision. Do not reread unrelated history on each tick. Before an action that changes state, verify the owner and the facts that could invalidate that action. If they changed, present the updated decision. After an uncertain effect, check its result before repeating it.

## Proof obligations for tests

- Vary formatting alone, including zero, one or two final labels, a missing footer, and an equivalent shell command. With identical real effects the decisions must agree.
- Hold the transcript constant and change one relevant fact. A replaced claim, new work, an outstanding required check or a later active worker must change the affected decision.
- Remove or fail each evidence source in turn. No failed read can silently prove safety. A supported independent proof may still settle that question.
- Replay the same completed handoff twice and lose the first acknowledgement. Count one effective release and at most one replacement. Recheck that a sibling assignment survives.
- Exercise both hosts, independent and shared lanes, and a plan change between observation and action. Assert preserved work on every refusal. Verify real publication and replacement races against an isolated Git origin.

Grounding in `skills/spec/tools/`: `crew/ordinary-picks.ts:14–58`, `crew/ordinary-capacity.ts:92–121`, `crew/worker-progress.ts:42–75`, `crew/lane-close-out.ts:24–61`, `plan/docs/task-evidence.ts:1–12`, `crew/managed-tick-picks.ts:57–81` and `commands/claim.ts:158–172`. The [fixture map](2026-12-18-craft-reuse.md) distinguishes existing coverage from acceptance work.
