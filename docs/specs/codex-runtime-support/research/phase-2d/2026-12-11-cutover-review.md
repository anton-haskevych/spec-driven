# Phase 2d cutover review

**Keep mixed writes off.** The [proposal](../phase-2d/2026-12-12-ownership-history.md) correctly requires every supported route to enforce the writer contract. Enumeration can reveal a blocker. It cannot prove that an older executable will stay out after the check. Keep Claude-only projects on their existing path. Codex can observe shared work and use the isolated local workflow.

Reviewed integration `ae5373d` and private `2d-entry` at `8f29ef0` against their shared ancestor `8b1b128`. Paths below are relative to `skills/spec/tools/`. This review used existing installed evidence and disposable runner fixtures only.

## What would change the decision

| Route | Existing evidence | Missing check |
|---|---|---|
| Fresh CLI and normal launch | [Claude 2.75.0](2026-12-11-native-reentry.md) refused an unsupported floor on ordinary selection. The Codex test explicitly chose the package. | Observe the actual executable, revision, source, session generation and checkout on ordinary entry for both hosts. Include overrides, linked trees, temporary trees and detached HEADs. Test the installed launcher and its child separately. |
| Native resume and desktop | [Ordinary Claude resume](2026-12-11-release-2.74.0.md) selected 2.72.0 after explicit 2.74.0. A later retry refused once the user installation advanced. Codex resumed context included old and new paths. | Resume a pre-upgrade session through each supported CLI and desktop route, including after a downgrade. Require compatible execution or host refusal before effects. Ordinary Codex selection and desktop behavior remain unproved. |
| Parked, loaded and background sessions | Claude retained an earlier alias. An [already loaded Codex controller](../../in-flight/phase-6.md) reported missing older hook paths after upgrade. | Account for the original process, its continuation, loaded daemon and outstanding children. Bind each execution to its current generation. Recheck after wake or reload. A hook listing cannot certify command execution. |
| Detached maintenance | [Older prune](2026-12-11-native-reentry.md) removed a protected fixture. [2.76.0](../phase-6/2026-12-11-release-2.76.0.md) refused automatic cleanup on explicit entry. | Prove old jobs and descendants ended, including pending starts, page answerers and crew work. Require a new child to join coordination before its first effect. Include a delayed answer and a delayed prune across upgrade and rollback. |

Require an enforceable native restriction on future incompatible entry, or a boundary shared by **every** writer before it can affect the repository. Existing evidence establishes neither. A successful sample cannot cover a route that can still select old code. If any supported route bypasses the check, freeze managed mutations, retain reservations and require compatible restart or review of a different strategy. Arbitrary manual execution of historical tools is outside the [contract](../../technical.md#storage-and-mixed-version-compatibility).

## Why the private implementation cannot activate

- `runtime/managed-installations.ts` accepts one Claude local registration whose project matches **any** listed root. Another linked checkout can have a different effective selection. Codex checks enabled configuration. `runtime/writer-installation.ts` checks cache contents and five files. None establishes which executable a loaded process will invoke. Restricting installs to a single cached version also excludes compatible coexistence.
- `runtime/writer.ts` checks receipts for visible roots and excludes observed continuations. The Claude input has already collapsed live processes by session ID. The Codex reader sees loaded threads and samples their latest turn. Neither proves all surviving processes have exited or binds delayed work to its initiating turn.
- `runtime/writer-state.ts` checks prune PID and crew files. `trees/prune-background.ts` spawns before writing the PID and completion removes the file without comparing ownership. An empty PID slot can overlap a running child. The detached page server in `page/process.ts` has separate state and can submit answers after the original session exits.
- The private `spec.ts` locks legacy claim and synchronous tree operations. Launch and crew only check on entry. Other writes lack integration's wider `dispatchLegacy` and delayed checks in `board/load.ts`, `page/serve.ts` and `trees/prune-guard.ts`. Preserve those checks. Reuse the invocation token, raw worktree enumeration and expected ref comparisons selectively.

## Two cleanup failures on the integration base

In a disposable fixture, `applyPrune` with the real `pruneGuard` and stub Git retained a parked session's tree. Each independent change below caused calls to both `worktree remove` and `branch -D`. The runner recorded requests without invoking Git.

1. Return exit 2, diagnostic stderr and empty stdout from the process lookup. `sessions/proc-starts.ts` uses stdout alone. The result looks like no live sessions.
2. Return matching process starts for two PIDs with the same session ID. Put the older parked PID inside the target and the newer PID outside. `sessions/live.ts` keeps only the newer PID before checking occupancy.

Use process-level evidence for destructive checks. Preserve the existing newest-session view for display. Distinguish failed inspection from verified absence and hold the tree on uncertainty. These fixes protect current cleanup independently of mixed activation.

## Activation and reversal

1. Before activation, establish the route guarantees above for each participating installation and machine. Account for configured and persisted sources, including owners and jobs outside the current checkout. Hold a reservation for unknown outcomes. A common-directory lease covers only one clone.
2. Under one invocation-specific lease, refresh raw membership, current writer generation, claims, coverage, checkout identity, branch tip and origin evidence before each effect. Compare the authoritative holder, target and origin generation at mutation. Require one winner across hosts, preservation on late resume or commit, and no release by a displaced owner.
3. For a compatible upgrade, reverify the contract and effective roots, renew generation evidence and preserve existing reservations. A higher directory version alone cannot authorize replacement.
4. For rollback below the floor, first stop new managed work under the same coordination. Verify all participating machines have drained workers, launches and maintenance, and no runtime-qualified local or origin claims remain. Reconcile any pending writes incompatible with the older reader. Unknown coverage, a changed origin, or a new entrant keeps the compatible release and floor in place. An exception requires an explicitly reviewed migration.
5. Exercise refusal with live state, then clean rollback and fresh compatible recovery in disposable repositories. Verify original records, refs and worktrees after each refusal. The private rollback checks visible writers and qualified documents but cannot establish the missing process and reentry guarantees. Removing the floor cannot stand in for that proof.
