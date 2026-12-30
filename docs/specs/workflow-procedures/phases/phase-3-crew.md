---
work: code
code: true
---

# Phase 3 — Give overseers and PR workers their own procedures

**Goal:** Select the right supervision, succession, remote work and PR instructions without duplicating the crew briefing.

**Outcome:** A replacement overseer continues the existing crew, and a worker keeps its assignment and review hold.

**Files to touch** (relative to `skills/spec/`)

- `oversee-crew.md`, `references/crew/`, `babysit.md`, `cloud-worker.md`
- `tools/spec.ts`, `tools/commands/crew/{show-crew,crew-commands}.ts`, `tools/crew/{start-request,cloud-brief}.ts`, `tools/context/{overview,babysit-pack}.ts`
- `tools/runtime/codex/invocation.ts`, `tools/tests/{crew-overview,crew-rotation,worker-start-requests,cloud-brief,context-babysit-pack,codex-entry}.test.ts`

## Implementation guidance

Trace a manual board crew, a single-spec crew and a successor through their actual first messages and the live briefing. Retain the accepted oversee shorthand where supported. Reuse Codex's initial briefing. Test Claude's two calls together. Initial context supplies the briefing step only. At the existing crew overseer call, connect the skill's briefing to the producer's role decision and packaged procedure. Keep standalone raw commands unchanged. Today tools/spec.ts only attaches the workflow callback for context on stdin. Include that adapter in scope and verify one briefing, no redispatch and no operating steps for a superseded owner. Keep the ordinary launch restriction on overseers. Only the existing rotation mechanism transfers ownership.

Pair a running owner with a paused successor, a failed transfer and a late successor. Preserve scope, workers, outstanding questions, delivery rules, limits and the existing recovery decisions. Explicit handoff pauses and relinquishes ownership. The old owner supervises until transfer is confirmed. A stale owner cannot start workers.

Compare the generated PR request with the equivalent direct babysit request. Preserve held PRs, draft choice, group identity, continuation and confirmed restart semantics. Check the original hold through command passthrough. A missing or unfinished group cannot authorize a merge. A shared final PR's change request goes to its held babysitter.

Use the same interpretation of explicit hold for the displayed group and command passthrough. With a fake PR, require the hold refusal before CI for `babysit alpha B hold`, `babysit alpha B HOLD` and `babysit alpha hold` with a final PR. In `babysit hold B` the spec name alone sets no hold. A verified worker hold still wins.

For each supported cloud provider test the rendered brief locally. Carry applicable build and review instructions in the brief itself. Keep provider instructions, branch and evidence requirements. Workers must be able to proceed without a local plugin. Never include local board, claim or PR actions as remote duties. The overseer owns reconciliation. No provider launch is required for this test.

Use the [shared entry and evidence rules](../technical.md). Record actual outcomes separately for Codex and Claude Code.

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.
