# Codex runtime support · controller handoff · 2026-12-11

## Start the next wave

The goal is the whole Claude Code spec workflow on Codex, including one overseer per spec through the final PR. Preserve Claude behavior, approval boundaries and the common scheduler. This is a clean release boundary. No phase has partial implementation to recover. Verify [progress](../progress.md), the actual branch tips and open PRs before starting a new wave.

| Last shipped | Evidence |
|---|---|
| [#63](https://github.com/anton-haskevych/spec-driven/pull/63) · 2.71.0 · `136634b` | F and H restored isolated execution, aliases, update, handoff and confirmed resume. Identical concurrent Git pushes can return an up-to-date response despite a stale lease. The record writer rereads instead of reporting a second winner. |
| [#64](https://github.com/anton-haskevych/spec-driven/pull/64) · 2.72.0 · `0826a7d` | G and K added read-only project observation and native edit feedback with fallback. [Installed checks](phase-2b/2026-12-11-release-2.72.0.md) and [main CI](https://github.com/anton-haskevych/spec-driven/actions/runs/48899577013) passed. Integration `d0f009c` and the squash had identical trees. |

Start [4d](../phases/phase-4d-local-cycle.md) and [2c](../phases/phase-2c-session-identity.md) together. The open work follows [the dependency graph](../design.md). Phase 5 is withdrawn. The final acceptance target is [phase 6](../phases/phase-6-compatibility-gates.md) against the [parity inventory](../workflow-parity.md).

### 4d · L · independent continuation

2.71.0 proved a real second root could resume after an **external test controller** arranged the transition. The plugin still needs to own that transition. Start with a failing test for a lost launch acknowledgement or a second writer. Recheck the outgoing thread, actual checkout, handoff commit, installed release and explicit phase. Reconcile before any retry. The successor must be a fresh root, stop at Stage A and wait for a separate confirmation turn. Preserve parked questions, unfinished work and approvals. Exercise recon, preflight, council, explicit checks and a real local change in the installed cycle.

Read `skills/spec/{native-entry,installed-local-cycle,execute,handoff,resume}.md`, then `tools/runtime/codex/{entry,probe,probe-rpc,scan,decode}.ts` under that skill. The existing transport for observation is intentionally read-only. Keep lifecycle control separate. The ordinary task launcher inherits its current directory. Native acceptance must prove the new thread actually booted in the assigned clone. Do not grant general worktree placement or unattended control here.

### 2c · M · qualified session identity

2b already has `loadRuntimeBoardInputs`, `buildRuntimeBoard`, source-qualified joins, PR display without synchronization and v3 output. Follow `tools/runtime/codex/observe.ts` into `commands/observe*.ts`, `board/{load,observed,observed-sessions,runtime-*}.ts` and the mixed Git fixture in `tests/board-joined-golden.git.test.ts`. Inspect `sessions/{facts,session-doc,list}.ts`, `board/session-docs.ts` and context callers for remaining Claude defaults and raw ID comparisons. Use the existing `sameSession` and `sessionKey`. Preserve host and holder information separately, even for equal native IDs. Prove missing, partial and disconnected source behavior. A session document does not reserve work. Coordinate changes to shared entry and identity interfaces with 4d.

### Subsequent releases

- 2c → 2d (ownership, cutover and cleanup safety) → 2e (shared writes). 2f needs both 2e and 4d. Preserve unknown fields and never release a claim on uncertain evidence.
- After 2f, run 4a → 4b alongside 3. Join them at 3a. Follow with 3b worker recovery, then 3c for both crew modes, then 6. Reuse `skills/spec/oversee-crew.md` §7 for the single-spec behavior. Test hold and auto, exact-head evidence, restarts, capacity and the final lane checks.
- Use one integration branch per spec. Give each fresh worker an exclusive clone at the latest verified integration tip. Merge one clean result at a time on a verification branch. Run the combined tests on a fixed checkout. Changing files while Bun is still running can mix cached and new modules. Advance integration only after the result passes.
- Use a clean release clone based on current remote main. Include only completed, tested scope. Check the final versioned package on the applicable [release scenarios](../pr-opening.md). After a squash, verify the remote tree, then incorporate its actual commit into integration without losing any later work. Keep authorization and local machine details outside the public branch.

## What to carry forward

Codex can read the shared project. It cannot yet take shared ownership or run a crew. The source controller can arrange parallel engineering workers separately. Test the actual installed paths and fingerprints instead of assuming the desktop session uses the latest release. See [hook review and isolation](../ledger/gotcha-codex-plugin-hook-review.md). Routine validation belongs to the agent. Leave the user's personal workflow alone.
