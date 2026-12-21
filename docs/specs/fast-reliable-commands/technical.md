# Command execution and recovery

Follow the [brief](product-brief.md) and [decisions](design.md). Paths below are relative to `skills/spec/tools/`. The [caller map](research/2026-12-20-wave-1-real-commands.md), [replays](research/2026-12-20-wave-2-safe-recovery.md) and [fixture map](research/2026-12-20-craft-command-families.md) give the starting points. Verify on the current revision.

## 1. Measure the whole command and remove avoidable startup

Start outside Bun in the measurement harness. End after capturing the caller's result and separately check the effect. Use monotonic offsets for imports, package inspection, discovery, connection, initialization, caller verification, admission, Git, dispatch and readback. Instrument only relevant boundaries. Separate spawn return, first output if observed, child exit and pipe closure. A deadline firing, a process stopping and an operation completing have different meanings.

A sample has `operation`, `host`, `stage`, `startMs`, `durationMs`, `outcome` and optional `limitMs` and `dispatch` (before, possible or confirmed). Use fixed stage names and bounded error categories. Never collect prompts, arguments, raw error strings, transcripts, paths, session IDs, addresses, tokens or environment dumps. Reuse the existing runner and transport. A shared collector belongs in `core/command-timing.ts` only if multiple callers need it. Keep successful stdout, structured responses and package evidence on stderr compatible. No always-on file logging or new user setup.

In ordinary planning, keep revision, exact author, checkout root, controller or assignment where relevant, writer and publication checks fresh. Caller-only evidence can never stand in for inventory. Work from `runtime/codex/probe.ts`, `scan.ts`, `desktop-caller.ts` and `writer-instance.ts`.

1. Prove selection with the configured CLI. Use existing version validation, including support for unequal valid versions. For a repeated command, reuse only stable endpoint selection evidence from this installation. Bind it to the verified CLI identity, configured home, selected package and observed link and socket target. Do not probe an arbitrary default socket ahead of a custom selector. If the mapping cannot be established, use the existing selector.
2. Connect afresh and verify the expected home and current caller. Reject a changed target, incomplete coverage or changed owner. On a missing or stale selection, discard it and rediscover before dispatch. Never replace a verified endpoint mid-action. Preserve the full checks for managed approvals, launch, installation checks, alternate endpoints and paired readers. No inferred CLI version from the server or from the creator of a stored thread.
3. For an unloaded Desktop caller, retain the complete result of the metadata read only within the same protected observation. Establish the app process before the read and recheck it after verifying the exact writable transcript. A full scan that omitted the caller still needs a targeted read. Retain the existing supported OS checks. Never reuse the authority from a previous command.
4. Keep a bounded recovery inside the original request for a demonstrably transient failure before dispatch. Recheck eligibility and scope. Stop when denied, paused, changed or genuinely unavailable. A retry must have a reason to succeed. Never relax a skill's writer refusal or add an outer replay loop.

If selection reuse cannot safely handle a platform, retain fresh discovery there. Demonstrate a measured improvement through the supported path before enabling any broader optimization. No resident service or private OS interface is required.

## 2. Reconcile one publication step at a time

```text
main     sync and verify → push exact commit → verify remote
feature  push branch → publish scoped snapshot → merge back locally → push branch
board    plan apply and readback (independent, never replayed by document recovery)
```

`commands/publish-docs.ts` orchestrates a normal save to main. Apply the same per-effect checks to branch-policy `commands/push.ts` and automatic or explicit `pushResolution` in `publish/resolve-docs.ts`, including its separate catch-up. Preserve each route's existing scope, hooks, leases and conflict rounds. Keep claim, PR and managed lane policies separate.

Reuse the pinned base for the same sync decision where safe. An earlier fetch cannot authorize overwriting a moved branch. Retain the code-on-default-branch check, pre-push hooks, exact destination, scope and concurrent-change checks. Never borrow a no-hook write from a managed lane. A failed fetch cannot silently bless old tracking data.

Pin the authorized source commit before the first push. Use that commit for snapshot base, diff and tree reads even if the process restarts before the snapshot exists. Preserve the caller’s path policy, including deletion reporting. The name in a snapshot subject does not filter its paths. Never pick up a later HEAD as part of this save. Recheck ownership and checkout before local merge and final publication.

For each effect capture the selected repository, destination ref, expected prior tip, exact proposed commit and covered paths before sending. Reuse existing Git evidence first. Persist minimal missing attempt facts only if restart cannot otherwise recover them. Use the existing private worktree or common-dir state. Reserve the step exclusively before dispatch, as in `publish/managed-lane-attempt.ts`. Use `claims/atomic-file.ts` to create or advance evidence conditionally. Only the caller that reserved the step may send. A competing invocation reconciles that exact attempt after checking ownership. Keep attempt records out of the published plan. Compare old and new records before removing only a resolved attempt. No new global lock.

| Observation | Next action |
|---|---|
| Refusal before push | Preserve the local state and report the actual conflict. Resume a transient read only when still authorized. |
| Success, or lost reply with the proposed commit verified at the destination | Credit that step once. Check current contents separately if another commit has since advanced the branch. |
| Explicit non-fast-forward | Recompute from the fresh tip within the existing conflict policy. Do not move unrelated files. |
| Unknown reply or remote unavailable | Keep the attempt. Recheck the original ref and ancestry, including a newer peer commit. Missing history, a changed owner or a momentarily unchanged tip alone cannot prove non-delivery. |
| Feature accepted but snapshot or local merge-back incomplete | Preserve the feature result. Continue from the pinned source or existing snapshot. On local merge failure stop before the final push. Verify that the intended branch commit contains the accepted snapshot before pushing it. |

Return the existing remote and close reports with accurate partial results. Cover the main, branch, linked checkout and offline paths on both hosts. Keep queued board edits and their own replay protocol separate.

## 3. Resolve worker follow-ups

Use the current `crew message`, `crew wait` and `crew tick` routes. Preserve controller revision, assignment, generation, PR hold, claim and checkout. Check the requested worker with the evidence needed for that operation. Keep full inventory for capacity and competing-owner decisions. A failed targeted read identifies the failed method, elapsed time and stage. It cannot mark a worker idle, free a slot or prevent supported work on unrelated assignments.

```text
verify → attach if needed → recheck current turn → send → reconcile
              ↘ unavailable                          ↘ uncertain
           preserve original owner              inspect the same attempt
```

- Treat `thread/resume` separately from `turn/start` and `turn/steer`. A failed attachment may leave a writer attached. Confirm the original server, owner and latest turn again before proceeding.
- Reuse `ordinary-history.ts`, `worker-pages.ts`, `worker-handoff.ts` and the existing private assignment store. Bind a pending follow-up to its original worker, controller revision, generation, operation, pre-send turn or item boundary and a stable fingerprint of the exact input. Keep follow-up evidence separate from the strict reservation schema and from pickup records. Follow `crew/pickup-evidence.ts` for assignment-keyed files under `crew/briefs/`. Older peers must still read their reservations. Recheck the attempt alongside the assignment for capacity and retirement. Reading an older reservation format alone cannot prove that an older controller accounts for pending delivery. Preserve the hold if that evidence is unavailable. Retain uncertainty across transfer. No plaintext message archive or new public protocol.
- Before a possible send, atomically record one pending attempt against the unchanged assignment and input boundary. Reuse the conditional write pattern in `crew/launch-receipt.ts`. A competing caller observes the pending attempt without sending. The transport callback follows `socket.send` and can only refine evidence. A crash between the two leaves a pending attempt. Resolve only the matching attempt, preserving a later one.
- For resume, require a new turn correlated with the original assignment and first input. For steer, the same turn ID is expected. Verify a new input past the observed boundary. Repeated identical inputs without a unique new occurrence, an interrupted page, another writer or an ambiguous match leave delivery uncertain. Local socket acceptance is insufficient. Acknowledgement proves acceptance only.
- Reconcile from the normal next observation. An already delivered message cannot be sent again. A definite failure before dispatch can resume after fresh authorization checks. For earlier assignments without a receipt, use existing independent proof when sufficient. Otherwise retain the claim and the exact unresolved reason. Never infer non-delivery from silence, elapsed time, an empty page or completed work in another client.
- Keep shutdown and retirement separate. Any release still needs the ordinary assignment, shutdown, claim, checkout and publication evidence. A merged PR alone never frees a babysitter. No blanket takeover, daemon restart or new permission for the controller to release another session's claim.

### Recovery after process exit in phases 2 and 3

Interrupt a disposable sender after the effect and before local cleanup. An exception that runs `finally` misses this case. After reconciling the original operation through its normal entry, verify an unrelated crew reservation can proceed and a live competitor remains protected. Account for the enclosing `workspace.legacy-*` marker. Use the identity and abandonment checks in `workspaces/interrupted-launch.ts` as precedent. Never infer abandonment from elapsed time or remote success. Phase 2 owns any shared admission edits. Phase 3 keeps its handling in the crew path and uses existing workspace APIs independently. Preserve unverifiable markers and report the blocker.

## 4. Validate a change set once

Extend the existing agent command `doctor <spec> --file <relative-path> [--file <relative-path> …]`. Preserve the single-file and full doctor forms. Validate each supplied path through the current containment checks. Deduplicate identical paths in first-seen order. Keep an explicit result per path, including missing, moved, escaped and unreadable inputs. Do not let one failure hide another. Summarize the count and list issues by path. Existing hooks remain errors-only.

Load package, permitted caller evidence and shared read inputs once per batch. Share graph or plan construction only within the same view. Guide links can need file-backed data while joined phases require the board. Keep frozen checks against committed text and retain existing scope and move/delete checks. Corrections start a fresh batch. No broader pilot command grammar or write authority. Update the shared and native agent instructions so real authors use the batch.

## 5. Read progress without misleading fallbacks

Keep ordinary local orientation, explicit local status and tables, live boards and published status distinct. Honor the local option through parsing and routing. Never contact origin, GitHub or the daemon for an ordinary explicitly local result. A protected checkout retains its required verification and must report unavailability without falling back to ordinary dispatch. Preserve the existing live defaults for Claude, live observation and explicit publication.

Resolve a unique named target before expanding unrelated plans when possible. Preserve scope, ambiguous-name refusal, the implicit newer default-branch notice, current edits, cache age and pending overlays. Retain existing output shapes. A frozen target without a readable authoritative view returns an explicit unavailable result. Only a real unplanned spec can appear empty. Keep workflow state unchanged during local orientation, including queues, refs, claims, PRs, registration and the plan version last shown to a working session. Existing derived document caches may populate and expire. A local question must not consume a pending plan-change notice. Preserve fresh published checks and explicit refusal when evidence changes.

## Measurement and release

Use the [original sample definitions](research/2026-12-20-wave-0-command-waterfall.md). Alternate baseline and candidate on the same Bun, Git, host, package inputs and project data. Separate cold and repeated runs, quiet and naturally busy conditions, ordinary and protected paths, local origin and hosted observations. Record sample size, median, nearest-rank p95, maximum, failures, child calls and dispatch counts. Include failures when explaining the tail. Do not add component percentiles or extrapolate preflight savings to full commands.

Rehearse writes only against a disposable origin and simulated workers. Verify installed behavior after an authorized release using read-only observations and the next real authorized operation. Never manufacture a live publication or repeat a worker request for a benchmark.
