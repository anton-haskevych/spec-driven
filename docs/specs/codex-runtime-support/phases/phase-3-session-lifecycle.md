---
needs: [2f]
pr: Q
---

# Phase 3 — Launch the correct interactive session

**Goal:** Generalize the isolated fresh-session transition to managed worktrees and supported terminals.

**Outcome:** Open the intended task in its assigned checkout with your usual model and permissions.

**Files to touch:**

- `tools/commands/launch.ts`, `tools/launch/{command-line,terminal}.ts`, `tools/runtime/{claude,codex}/`
- Focused tests under `skills/spec/tools/tests/` and installed checks in [the release plan](../pr-opening.md).

## Implementation guidance

Reuse the local launch mechanics from 4d and asset discovery from 2a. Separate request data from launch dependencies. Keep the approved thin spec command over existing dispatch, with routine operations handled by the agent. Preserve Claude terminal selection including Orca.

## Deliverables

- [ ] Construct validated plans for both hosts using native arguments, explicit skills, spec, phase, working directory and release. Refuse unsupported launches before placement or brief writes.
- [ ] Check the launch against published phase grouping and current workspace evidence. Distinguish terminal acknowledgement from a verified fresh session and from ownership of a background worker.
- [ ] Prove the actual request, checkout and loaded assets in a real new session. Cover busy trees, quoting, missing terminal support, lost responses and no duplicate retries.
