---
needs: [2e, 2f, 3, 3a, 3b, 3c, 2g, 2h, 2i, 2j, 2k, 2l, 2m, 2n, 2o, 2p, 3d, 3e, 3f, 3g, 3h, 3i, 3j, 3k, 3l, 3m, 4a, 4b, 4e, 4f, 4g, 4h, 4i, 3n, 3o, 3ga, 3gb, 3gc, 4j, 2q, 2u, 4k, 3p, 2r, 2s, 2t, 4l, 2v, 2w, 6b]
pr: U
---

# Phase 6 — Run and recover a crew through delivery

**Outcome:** One request runs an existing spec or a board-wide crew through handoff, refill and the permitted PR outcome. A restart resumes the same work once. The user can tell what shipped.

## Implementation guidance

Exercise the same dispatcher, writers and host adapters used in 6a and 6b. Reuse working automation from 2.90.0. Retire superseded pilot assembly, fixtures, duplicated prompts and tests as the real paths cover their behavior. Preserve useful fault injection and compatibility regressions. Recheck only affected boundaries at each change, then verify the complete installed loop.

**`rebind writers`, `rollback writers` and the paired Claude reads are gone** since `fast-spec-operations` phase 5 (commit `0ad8017`). They needed a `writer-floor.json` that no code creates.

**The unused private PR-hold code is gone.** Anton decided on December 22 to delete it instead of keeping it for this phase. Commit `5f803455` in PR A of `fast-spec-operations` holds the 55 files. Reuse `pr hold`, `pr merge` and babysit for held PRs.

## Start an existing spec from Desktop or CLI

**Verified on the candidate.** [PR #89](https://github.com/anton-haskevych/spec-driven/pull/89) merged the fixes in 2.93.3. The [Codex run](../research/phase-6/2026-12-15-ordinary-start-results.md) joined a file plan, closed two workers with one refill and stopped at the PR decision. Task 6.1 still needs the installed Desktop and CLI paths. Compare each with the [earlier Desktop lookup](../research/phase-6/2026-12-14-release-2.92.0.md).

Use the installed plugin from an ordinary main checkout. Give it just `/spec oversee-crew fast-tests`. Reproduce the [December 14 starting state](../in-flight/phase-6.md#december-14-desktop-crew-failure) in a disposable project for writes. Keep the real crew and its claims intact.

1. Identify the active controller, its host and checkout automatically in both Codex Desktop and CLI. Cover the case where the default daemon omits a live Desktop chat. A matching directory alone cannot establish ownership. If identity is uncertain, name the missing evidence and stop before changing the plan, claims or workers.
2. When project policy permits, join the existing file plan to the board once through the shared join flow. Preserve completed work, dependencies and PR groups. Reuse an existing record on retry. Respect disabled recording and unresolved conflicts. Never silently start an untracked crew.
3. Reconcile prior branches, worktrees, open work and live owners before placement. Resume verified work or isolate new work from obsolete branches automatically. Preserve unpublished edits, commits and claims. A missing controller in a partial session list is insufficient for takeover. If branch creation fails or races another writer, verify the intended base before reporting success or dispatching.

The first eligible work in this example is 3b. Verify a real worker receives the current plan, hands off and frees its slot for the next eligible phase. Repeat or reconnect without duplicating an assignment. Require zero routine replies, manual joins, checkout preparation or fallback approvals. Report a specific blocker when action is unsafe. Keep genuine decisions and the project's shipping policy, defaulting to a review hold.

## Deliverables

- [ ] Pass the [installed named crew scenario](#start-an-existing-spec-from-desktop-or-cli) on Desktop and CLI. Record the initiating request, controller, plan source, first assignment, handoff, refill and actual user replies for each host.
- [ ] Start with a real created and reviewed plan. Exercise one named run and board-wide operation, parallel and dependent lanes, capacity, a blocked lane, pause and restart. Verify exactly one replacement per vacancy, no repeated launch after a lost response and no abandoned workers.
- [ ] Run interactive and authorized unattended PR handling. Verify review holds, changes to the branch tip, deployment waits, recovery, merge-back and release of the correct work. Test upgrade, hook delivery, rollback and clean reinstall on the release candidate.
- [ ] Enforce [confirmation parity](../workflow-parity.md#confirmation-parity) for all twelve CP1 outcomes. Compare actual prompts, actors and effects on both hosts. Fail on unnecessary interruptions, simulated approval, missing decisions or duplicate actions. Keep parity open while caller, installed, compatibility or public evidence is missing.
- [ ] Make missing modes, aliases, commands, roles, hooks, package contents and adapter boundary regressions fail the existing checks.
- [ ] Document verified versions, setup, recovery and rollback limits. Reconcile every inventory row against the required installed evidence.
