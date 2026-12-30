---
work: code
code: true
---

# Phase 5 · Deliver the relevant knowledge to each worker

**Goal:** Deliver the decision and applicable evidence through real context packs and remote briefs, with recovery when content is missing or clipped.

**Outcome:** Manual, resumed and assigned workers can make the same informed decision without opening the original conversation.

**Files to touch** (relative to `skills/spec/`)

- `resume.md`, `execute.md`, `references/worker.md`, `cloud-worker.md`
- `tools/commands/context.ts`, `tools/context/{packs,phase-block,ledger-block,ledger-scope,references,branch-documents,execute-delivery,worker-startup,worker-result}.ts`
- `tools/commands/crew/{cloud-steps,start-check,launch-worker}.ts`, `tools/crew/{brief,phase-text,cloud-brief}.ts` as applicable. Keep eligibility unchanged.
- `tools/tests/{context-command,context-startup,context-limits,context-joined,crew-brief,cloud-brief}.test.ts`

## Implementation guidance

Use the [worker delivery rules](../technical.md#what-reaches-the-worker) and the published fixture from phase 2. Compare direct execute, confirmed resume, a generated local assignment and the actual remote brief with the eligible offline harness variant. Exercise design only through direct work and resume, and verify both crew refusals. Build on existing phase rendering and scoped ledger readers. Do not infer importance from keywords or open the entire research tree.

Exercise a material source beyond the ordinary phase display limit, omitted ledger rows, a required prep reference and a newer branch document. Include an unrelated private research file, superseded advice and a misleading quotation. Confirm the worker sees the current constraint and only the relevant supporting evidence. Keep the retained assignment locator, length and recovery steps intact for local workers. Direct execution must recover through the correct phase source even without a retained worker file.

Test a qualification in sentence two and a required link beyond the cutoff alongside an optional broken link. Verify the actual recovered text from the selected version, including a later correction that contradicts an early example. Use the budget correction variant on resume. Keep older free-form guidance usable.

Check [source selection](../ledger/decision-source-selection.md) through the production `briefFor` and `phaseText` path, including a scaffold, a divergent private overseer copy, a published correction and a required merge. Exercise [instruction replacement](../ledger/decision-active-corrections.md) on local and remote delivery. At the transition from context-only resume to authorized work, recheck the selected guidance and required sources even if status is identical. Refresh only changed or uncertain inputs.

Check provider-specific briefs without contacting a live provider. No author-local path may be the sole source. Preserve startup refusal, a limited assignment, holds, read-only resume and ownership. Test an unavailable mandatory input separately from an irrelevant broken link. No missing input can expand a worker's authority.

Run the [fresh-worker exercise](../technical.md#fresh-worker-exercise) using the candidate and no chat history. Compare what the agent actually received and what it concluded with the independent expected facts. Distinguish a successfully assembled brief from observed agent behavior. Record host and coverage limits in the usual handoff.

See [release ownership and shared files](../pr-opening.md) before editing. Keep validation with the change that delivers the behavior.

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
