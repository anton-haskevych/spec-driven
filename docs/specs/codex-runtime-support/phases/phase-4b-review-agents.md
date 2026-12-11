---
needs: [4a]
pr: J
---

# Phase 4b — Run the council and specialist reviewers

**Goal:** Bind canonical personas and review policy to native delegation.

**Outcome:** Get an independent review from a fresh session with the same specialists and decisions as Claude.

**Files to touch:**

- `review.md`, `installed-local-cycle.md`, `tools/launch/`, `tools/runtime/codex/`, `agents/*.md`, `skills/persona-council/`, `skills/phase-preflight/`, `skills/code-quality-review/`
- Focused tests under `skills/spec/tools/tests/` and installed checks in [the release plan](../pr-opening.md).

## Implementation guidance

Use project overrides first and load canonical instructions explicitly when needed. Preserve the host's configured model. A reviewer response is evidence of that lens only. Exercise native parallelism and report any capacity gap without silently dropping reviewers.

## Deliverables

- [ ] Bind principal engineer, integration architect, prior-art reviewer, adversarial tester, code-quality reviewer, debugger and deep research analyst. Exercise parallel recon and phase preflight as well as review.
- [ ] Run the whole-spec persona council before the five independent reviewers in a fresh thread. Preserve verification, synthesis, user decisions at genuine forks and immutable findings.
- [ ] Demonstrate real installed delegation, a project override, missing-result handling and a scoped local review commit. Reuse the 4d transition for fresh review. Refuse a busy checkout or an author reviewing their own plan. Keep isolated work local.
- [ ] On one installed release exercise the full isolated cycle from idea through prep and create together, fresh council and review, fresh execute with recon, preflight, tests and progress, local handoff and independent confirmed resume.
- [ ] On the managed path verify authorized review publication and pickup across hosts in both directions, including a spec prepared in Claude and reviewed in Codex. Preserve approval stops and recover an interrupted send.
