# Shared implementation

Keep the current host entries and command syntax. Paths below are relative to `skills/spec/tools/`. The [evidence](research/2026-12-27-parallel-work.md) identifies the original callers. The board remains authoritative for tasks and claims. Git remains authoritative for published documents.

## Publishing one plan

For `publish-docs <name>` on main and the matching send from `finish`, resolve a unique root or nested spec. Capture the repository, destination ref, source commit, original comparison base, permitted relative paths and deletions. Include only explicitly authorized companion documents within the existing publication policy. Treat dirty, staged and subsequent edits as separate. Reject an ambiguous root.

Use the existing snapshot and scratch index helpers. Select the delta from base to source before constructing a proposal. Apply it by three-way merge against current remote main. Include only the authorized result, with remote main as the sole parent when isolating mixed history. A filtered tree with an unrelated parent still leaks history. Do not infer deletions by comparing a stale checkout directly with current main. Leave the working folder, branch and index alone. Local main can follow origin separately when safe.

Check the actual proposed content, paths and ancestry, including secrets, file types and deletions. Keep push hooks and existing approvals. A feature snapshot already checked by a branch push has different assumptions. Reuse its merge logic without inheriting that exemption. Leave feature branch ancestry, lanes and explicit whole-branch pushes intact.

Give selection, resolution, pending checks and close the same scope. Compare with the accepted version so an isolated save can settle even when the local commit is absent from remote ancestry. Retain the base for later edits. Never replay an accepted change over a newer remote edit. Keep unresolved changes in the existing resolution flow.

## Reading one plan

In `plan/join-copies.ts` and `plan/tidy-holders.ts`, start with the requested name and all supported spec roots. Include old and current paths for moves or deletions. Restrict status and diff to literal paths. Preserve edits on merged branches and distinguish a stale untouched copy from new work using the branch point. Share immutable comparisons by exact commit pair and scope within the operation. A dirty worktree needs a current read.

In `commands/join-tidy.ts` compute the proposed edits before calling holder discovery. Skip it for an empty result. For actual edits retain current local and remote checks before writing. Never decide that an unreadable target is clean. Avoid unrelated status requests altogether. Keep full-project views available to their existing callers.

## Coordinating main

Prepare outside the critical section. Reuse hub leases keyed by normalized remote identity and destination ref across clones, hosts and source branches. Acquire ownership for the final fresh read, composition and conditional update. Recheck ownership and the expected tip before sending. Release on completion or recover abandoned ownership through existing lease handling. Keep unrelated refs moving. Retain the remote condition for external writers and other machines.

Use one Git reply classifier in author, lane and main edit paths. A proven tip race rebuilds only the proposal. A missing reply requires checking the recorded commit on the destination before any resend. A hook or policy refusal stops the attempt and retains its reason. A real content conflict affects only that request. Return structured state to `close/finish.ts` so a second pass cannot replay a terminal failure or print superseded failures. No new bulk operation is required.

## Closing with publication pending

Extend the existing hub additively. Each accepted request needs an independent stable ID, project and clone, destination, scope, owner, pinned source and base, expected tip, attempted commit and current result. Keep Git objects reachable before acknowledging the durable record. Preserve existing per-branch attempts for reconciliation. Old readers must not mistake pending work for a clean close. Use existing compatibility guards for writers that cannot preserve the new state.

```text
saved → sending → confirmed → dependent work can resume
           ├─ reply lost → reconcile exact proposal → confirmed or still pending
           └─ conflict or policy hold → retain inputs and reason
```

Use existing detached work and wakeup patterns. Keep hook execution separate from the board sender. Recover on the normal wake path after process loss without the original checkout's current HEAD. Preserve ordering for overlapping paths and allow independent work past a hold. Do not acknowledge safe closure until ownership and recovery are durable. Link deferred release, cleanup and remote-dependent starts to the exact request. Release pins only after settlement and safe handoff. Preserve later edits separately. No new user command.
