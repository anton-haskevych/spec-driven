---
date: 2026-12-18
wave: 3
lens: craft
slug: reuse
brief: product-brief.md
---

# Where to simplify and how to prove it

*Immutable prep snapshot. Read [the incident evidence](2026-12-18-wave-1-crew-evidence.md) and [the recovery boundaries](2026-12-18-wave-2-recovery-boundaries.md) first. Paths are relative to `skills/spec/tools/` unless marked repository root. Baseline 2.95.0.*

## Verified

### Placement and ownership

| Work | Existing home and exemplar | Keep out |
|---|---|---|
| Remove handoff format gates | `crew/close-out.ts:18–35` owns the outcome. `crew/close-out-run.ts:44–99` gathers facts. `commands/crew/tick-ports.ts:23–40` connects both tick and check to the same decision. `crew/tick-step.ts:33–57` owns notices and next work. | No second validator of transcript grammar, shell commands or commit punctuation. Preserve the distinction between an assignment ending and a phase passing. |
| Worker and helper evidence | Reuse `runtime/crew-host.ts:23–35` with `runtime/claude/crew.ts:8–24` and `runtime/codex/native-crew.ts:80–95`. Keep host history interpretation inside the adapters. | No native or transcript imports from shared policy, even indirectly (`tests/runtime-boundaries.test.ts:10–23,55–62`). No changes to unrelated review, approval or babysitter protocols. |
| Claim recovery and publication | Keep proof at `publish/snapshot.ts:73–108`, `core/merge-tree.ts:8–20` and `claims/release-recovery.ts:77–99`. Look to `commands/crew/tick-retire.ts` for orchestration. | An overseer may not impersonate a worker. Reuse exact conditional writes. Do not convert uncertain evidence into a fresh attempt. |
| Ownership and parallelism | Keep owner decisions by `crew/overseer.ts`, run changes by `crew/run-state.ts`, slot lifecycle by `crew/background-admission.ts` and `crew/reservations.ts`, and shared writer admission by `workspaces/coordination.ts`. | Avoid one new global lock, scheduler, database or change to unrelated board ownership. No host-specific scheduling policy. |
| Short commands | Prefer extending the existing `codex.ts` and `spec.ts` entries and tested parsing in `runtime/codex/invocation.ts`. If needed, a thin repository-root `bin/spec` should follow the executable entry convention in `spec.ts`. Keep typed logic under tools. | Root `bin/` sits outside the current `tsconfig.json:13` include, `tests/packaged-imports.test.ts:8–29` scan and `runtime/codex/candidate.ts:105–118` skills glob. Cover any new executable explicitly. Never install a second updater or globally select the newest cache. |
| Contributor checks | For a new structural rule, follow `tests/runtime-boundaries.test.ts`. If shared with an edit hook, a candidate `tests/contributor-checks.ts` plus `tests/contributor-checks.test.ts` can follow `tests/real-git/debt-scan.ts` and `tests/real-git/scan.test.ts`. A local runner `scripts/contributor-checks.ts` at repository root can follow `scripts/test-feedback.ts:1–15`. | Neither customer hooks nor shipped tools should import dev packages. The local untracked pre-commit script is not team infrastructure. Preserve normal checks when host hooks are absent. |

### Order and shared files

Start with ordinary completion and failed pickup. Transfer and disjoint plan edits can be investigated separately, but agree who owns the run and reservation writes before concurrent implementation. Launch parallelism depends on safe cancellation and sibling-safe run updates. Independent reads and short command discovery can proceed separately. Keep one owner for shared dispatcher, native crew adapter and ordinary integration fixture edits. Ship the narrow regression checks alongside each change. Treat the fast-test scanner and CI baseline extraction as optional improvements coordinated with fast-tests.

## Reuse

### Fixtures and observable outcomes

**Remove the circular test assumption first.** `tests/crew-joined-socket.ts:118–136` makes a turn completed and a worker idle only when there is a report. Removing the report currently tests an active worker. Let turn state and message history vary independently in that fixture. A missing or unusually formatted message must be able to coexist with a completed turn.

| Boundary | Extend this coverage | What to observe |
|---|---|---|
| Ordinary Codex | `tests/crew-overseer-command.git.test.ts:1–4` runs `ordinaryChecks` from `tests/crew-ordinary-git.ts:66–80,159–200` through the packaged entry with a simulated daemon and real Git origin. | Hold work, identity and shutdown constant. Vary two finals, no label, no report, later commentary, a steering message and phrasing. Verify same-lane refill exactly once, the successor's claim and unchanged prior work. Then vary real evidence and require the specific hold. Preserve strict isolated protocols in `tests/codex-worker-observe.test.ts:82–97`. |
| Claude and shared decisions | `tests/sessions-transcript.test.ts:10–20`, `crew-check-fixture.ts:3–8`, `crew-check.git.test.ts:56–78`, `crew-tick-step.test.ts:45–69,133–167` under tests | Replace assertions requiring the literal footer with outcomes for missing or reworded prose. Preserve questions, continuation, PR group notices and final PR holds. Do not count a later message as worker activity or approval by itself. |
| Claim and publication | `tests/crew-recovery.test.ts:33–65`, `tests/claims-remote.git.test.ts:21–49`, `tests/snapshot.git.test.ts:217–232` | Use scripted Git for a false clean result, changed holder, unresolved pickup, changed branch or stale assignment. Use bare origin for a real conditional deletion, a concurrent replacement and reply loss. Exercise identical, additional, missing, removed and conflicting docs in real Git. `tests/core-merge-tree.test.ts:7–22` alone covers parsing and arguments. |
| Overlap, crashes and capacity | `tests/crew-pickup.test.ts:54–97`, `tests/crew-host.test.ts:117–146`, `tests/crew-ordinary-capacity.test.ts:99–165` | Pause a real plan edit and require a disjoint launch to finish while paused. Reverse arrival order. Force a setup error and interrupt on both sides of the send. Assert no leaked pre-send reservation, no duplicate after a lost reply and only one winner for slot six. Use explicit barriers, not sleeps. Check sibling entries after simultaneous appends. |
| Successor | `tests/crew-overseer.test.ts:13–44`, `tests/crew-overseer-command.test.ts:23–85`, `tests/crew-tick.git.test.ts:145–159`, `tests/desktop-caller.test.ts:14–25` | Set status explicitly since `tests/factories.ts:70–71` defaults to idle. Distinguish hidden, idle, busy, parked, wrong checkout and unreadable. Wake the displaced controller before and after a successor becomes idle. Check no action, no reassignment and no loss of caps, workers, holds or handoff. |
| Discovery and feedback | `tests/crew-route.test.ts:10–26`, `tests/codex-packaged-entry.git.test.ts:35–48`, `tests/plugin-hooks-wiring.test.ts:13–26`, `tests/codex-hooks.test.ts:61–168` | Exercise real packaged commands with no manual setup on both hosts. Verify initial install, alias, upgrade, still-open predecessor, rollback, missing hooks and unrelated edits. Compare original outputs, revision limits and refusal behavior. |

Use `tests/crew-fake-deps.ts:13–43` for typed crew dependencies, `tests/crew-tick-fast.ts:21–42` for cheap tick fixtures and existing isolated Git fixtures only at real boundaries. Keep tests independent. See ledger entries `gotcha-fast-crew-tests-use-crew-fake-deps`, `gotcha-bun-scan-imports-needs-the-right-loader-and-no-shebang`, `gotcha-hook-payload-cwd-follows-cd`, `gotcha-find-project-dir-is-not-the-git-root`, `gotcha-runner-stdout-is-decoded-text` and `principle-fault-inject-a-gatherer-that-can-say-safe`. The old `crew-deps.ts` example is historical. Follow the current factories.

### Extractions and limits

- Keep the common close-out path for manual check and tick. Keep the existing launch function for direct and automatic dispatch. Do not add a second scheduler, report grammar or blanket exception to legacy protection.
- Use the existing checkout path reader, capacity calculation and bounded runner first. Preserve failed reads, canonicalization, output order and independent timeouts. Test outputs and call counts with `tests/git.test.ts`, `tests/run.test.ts` and the read fixtures in wave 2. Decoded text cannot substitute for bytes. No cross-command cache for changing ownership.
- Share one development check per mechanically proven issue between lint and advisory feedback. Keep distinct meanings of package imports, host boundaries and target-specific reachability. Test a true violation and legitimate counterexample. Require no new agent prompt or runtime dependency. Keep release checks authoritative.
- Apply the repository's [project gates](../../_playbook/gates.md). The fast tier must remain Git-free. Use existing allowlisted real-Git cases and avoid expanding the test debt baseline. End-to-end host acceptance remains distinct from simulated evidence.

## Still open

For the design discussion, settle how to preserve explicit continuation and human notes without mandatory wording, what durable pickup or transfer facts are missing, and which contributor checks should block. Select the shortest supported invocation per host after installed probes. Treat unresolved host state as a scoped report, not grounds to guess success. These are design choices and acceptance work. The source locations, affected callers and test families are identified.
