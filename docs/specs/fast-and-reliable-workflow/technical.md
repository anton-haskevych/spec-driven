# Shared implementation

Keep the current host entries and existing invocations valid. Paths below are relative to `skills/spec/tools/`. The [evidence](research/2026-12-27-parallel-work.md) identifies the original callers. The board remains authoritative for tasks and claims. Git remains authoritative for published documents.

## Publishing one plan

For `publish-docs <name>` on main and the matching send from `finish`, resolve a unique root or nested spec. Capture the repository, destination ref, source commit, original comparison base, permitted relative paths and deletions. Include only explicitly authorized companion documents within the existing publication policy. Treat dirty, staged and subsequent edits as separate. Reject an ambiguous root.

Capture at shared command entry before the optional board refresh in `dispatch.ts`, including the named path through finish. Take the main folder turn only to capture local inputs. Release it before waiting on network work or hooks. Validate the captured commit, authority, repository and destination at send time. A later commit must neither invalidate nor expand that isolated request. Keep live checkout checks for operations that actually move it.

During registration distinguish a checkout warning from a conflict on the requested paths. Preserve a warning when the target may be stale. Never direct this session to resolve another plan's conflict. Report the actual publication outcome separately.

Use the existing snapshot and scratch index helpers. Select the delta from base to source before constructing a proposal. Apply it by three-way merge against current remote main. Include only the authorized result, with remote main as the sole parent when isolating mixed history. A filtered tree with an unrelated parent still leaks history. Do not infer deletions by comparing a stale checkout directly with current main. Leave the working folder, branch and index alone. Local main can follow origin separately when safe.

Check the actual proposed content, paths and ancestry, including secrets, file types and deletions. Keep push hooks and existing approvals. A feature snapshot already checked by a branch push has different assumptions. Reuse its merge logic without inheriting that exemption. Leave feature branch ancestry, lanes and explicit whole-branch pushes intact.

Carry the same scope from the caller through selection, resolution, pending checks and close. Reuse the repeatable `--also <path>` input of `finish` and `close-check` for agent-issued `publish-docs <name>`. The mode supplies only its authorized companion files, including both ends of a promoted card move or the parent file it changed for a spin-off. Normalize to literal repository-relative paths and validate against document policy, including deleted entries at the base. Reject directory expansion, paths outside the repository and unauthorized files. A bare named request covers only its folder. Preserve companions through `close/points.ts` and `commands/finish.ts`.

For an isolated conflict retain the source, comparison bases and exact scope in the resolution round. Validate every resolved change against that scope. Use the resolved tree to build a fresh proposal with the destination tip as its only parent. Run the same checks and hooks as a clean named save and record the actual commit sent. Leave shared main untouched. For both paths use `NOTHING_ELSE` to suppress implicit tags and submodule pushes. If the publisher is unavailable, retain the commit and report unsent work. Never substitute a raw push of HEAD.

Before clearing attempt progress, persist a receipt pairing the scoped local source and base with the accepted destination commit and paths, including deletions. Use it in close, recovery and unsaved-work warnings even when the original commit never reached main. For each covered path use its accepted local version as the three-way comparison base for later edits. Newly included paths keep their own baseline. Preserve intervening remote edits and never replay settled work. If required evidence cannot be read, keep the affected work open.

## Reading one plan

In `plan/join-copies.ts` and `plan/tidy-holders.ts`, start with the requested name and all supported spec roots. Include old and current paths for moves or deletions. Restrict status and diff to literal paths. Preserve edits on merged branches and distinguish a stale untouched copy from new work using the branch point. Share immutable comparisons by exact commit pair and scope within the operation. A dirty worktree needs a current read.

In `commands/join-tidy.ts` compute the proposed edits before calling holder discovery. Skip it for an empty result. For actual edits retain current local and remote checks before writing. Never decide that an unreadable target is clean. Avoid unrelated status requests altogether. Keep full-project views available to their existing callers.

Carry the actual path through copy selection. Reuse the literal, NUL-delimited queries in `plan/tidy-holders.ts` with rename detection disabled. A missing marker on disk can mean deletion. Compare with the committed paths before excluding a tree. Preserve moves and stop on conflicting copies or an unresolved deletion before writing either ref. Never select the first match by enumeration order.

For a changed copy compare plan entries with their branch-point versions before merging evidence. If main reopened Alpha and a stale copy newly ticked Beta, import Beta and keep Alpha open. A prose edit alone supplies no ticks. Match by task identity and retain existing checks for approvals, evidence and unmatched obligations. Validate the reconciled changes without treating unchanged stale entries as new work. On genuine ambiguity leave both refs unchanged.

## Coordinating main

Prepare outside the critical section. Reuse hub leases keyed by normalized remote identity and destination ref across clones, hosts and source branches. Acquire ownership for the final fresh read, composition and conditional update. Recheck ownership and the expected tip before sending. Release on completion or recover abandoned ownership through existing lease handling. Keep unrelated refs moving. Retain the remote condition for external writers and other machines.

Place coordination before any competing sender can be turned away by `publish/publications.ts`. Reuse `hub/project-id.ts` for grouping and keep the exact origin validation in `publish/save-scope.ts`. Wait automatically outside the folder turn and database transaction. Preserve another sender's pending evidence. A healthy slow hook must retain its turn. Recheck the lease epoch before crediting a result after a takeover.

Use one Git reply classifier in author, lane and main edit paths. A proven tip race rebuilds only the proposal. A missing reply requires checking the recorded commit on the destination before any resend. A hook or policy refusal stops the attempt and retains its reason. A real content conflict affects only that request. Return structured state to `close/finish.ts` so a second pass cannot replay a terminal failure or print superseded failures. No new bulk operation is required.

## Closing with publication pending

Extend the existing hub additively. Each accepted request needs an independent stable ID, project and clone, destination, scope, owner, pinned source and base, expected tip, attempted commit and current result. Keep Git objects reachable before acknowledging the durable record. Preserve existing per-branch attempts for reconciliation. Old readers must not mistake pending work for a clean close. Use existing compatibility guards for writers that cannot preserve the new state.

```text
saved → sending → confirmed → dependent work can resume
           ├─ reply lost → reconcile exact proposal → confirmed or still pending
           └─ conflict or policy hold → retain inputs and reason
```

Use existing detached work and wakeup patterns. Keep hook execution separate from the board sender. Recover on the normal wake path after process loss without the original checkout's current HEAD. Preserve ordering for overlapping paths and allow independent work past a hold. Do not acknowledge safe closure until ownership and recovery are durable. Link deferred release, cleanup and remote-dependent starts to the exact request. Release pins only after settlement and safe handoff. Preserve later edits separately. No new user command.

When the hub already proves local safety, the named send, finish and following close-check must return without a foreground refresh. Include the publication state in the close verdict. Missing safety evidence stays visible and blocks a safe verdict. Preserve cold-start reads when required to establish facts. A checkout warning alone cannot contradict confirmed delivery.

Tie each closing to its current revision and outstanding request IDs. Check those obligations in the transaction reserving claim return, including local continuation, explicit release and ended-worker settlement. A stale completion cannot delete a replacement closing. Use the receipt in `sync/give-back.ts` for the document obligation only. Keep existing protections for other commits, board changes, copies and ownership.

Delivery records readiness. Launch and crew own starts. Persist the authorized request, host and attempt identity before issuing a start, following `crew/actions/start-session.ts`. A detached process cannot infer the host from its environment. Recheck eligibility, placement and the saved version before starting. A local review can use a proven matching copy. A remote-dependent start waits for its version. Use host lookup or registration evidence to reconcile an uncertain start. Leave it pending if unresolved. Without a request, launch nothing.
