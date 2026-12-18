# Implementation contracts

All tool paths start at `skills/spec/tools/`. Keep shared policy in the existing shared handlers. Host adapters supply evidence and perform their own launches. See [the failure trace](research/2026-12-16-wave-1-crew-startup.md), [the ownership probes](research/2026-12-16-wave-2-ownership-and-slots.md) and [the installed reproduction](research/2026-12-16-wave-3-compatibility.md).

## 1. Count current work, preserve history

### Decision for old Claude launches

**Count reservations first.** Add only current work they do not cover. Keep machine occupancy, per-run limits and target protection separate. A missing workspace need not prevent counting one job. A run entry can still block its target or a dependent lane after the machine slot is free. Remove the requirement that every line in every old run resolve to a job. Never infer that a phase finished, a claim expired or a checkout is free from this count.

| Evidence | Effect on the shared limit | Effect on ownership |
|---|---|---|
| Valid execution reservation, even before a reply | One until verified release. A matching job adds zero. | Keep the original target and checkout. |
| Unreserved working or blocked execution | Count once across all projects. | Protect its target even if its original directory disappeared. |
| One identifiable possible execution with uncertain state | Charge one possible slot. | Hold affected work. Do not guess a missing identity. |
| Confirmed terminal legacy job or old Claude row absent from a complete, supported inventory | Zero. Keep its history. | No automatic close, takeover or release. A conflicting outstanding entry still needs resolution. |
| Valid claim for unrelated work | Zero by itself. | Preserve it and its workspace. |
| Missing source coverage, unbounded uncertainty, corrupt reservation or lost index binding | Refuse the affected admission with the concrete reason. | No cleanup or substitute launch. |

This is an upper bound. With three reservations, one of them also visible in the roster, one other blocked execution and one possible execution, five slots are occupied. One new execute worker fits. Use the existing machine limit of six, lower per-run caps and separate babysitter cap. Do not count reviewers, controllers or helpers as execution workers. Count independent execution assignments too.

### Which evidence to read

**Discovery.** In `runtime/codex/ordinary-crew.ts`, read checkout-bound owned handles from each `crew/reservations.json` under the current and registered Git common directories’ `spec-board/` folders. Use the existing decoder in `crew/reservations-document.ts`. Validate canonical directories and the operational file type before reading. Use the run names in `crew/deps.ts` only where runs are needed. Ignore supporting files and directories. Reject unsafe links or malformed operational records. Keep strict recovery and writer checks intact.

**Admission.** Use the same accounting at first automatic enrollment and at each reservation. Under the [compatible writer agreement](../codex-runtime-support/ledger/decision-compatible-writers.md), establish which starts use reservations and which earlier jobs can still execute outside them. Reuse the verification in `crew/machine-index.ts` for reconciliation or verified drain. An older membership can skip verification, so confirm what it covers before relying on it. Missing bindings in a previously enrolled repository still require recovery. Neither the agreement nor a missing index proves an empty machine.

- Prefer reservations for covered work. For Claude callers reuse the native roster and title parser. Count an identifiable blocked or possible execution even when its checkout is gone. Count jobs outside registered repositories without opening every directory through Git. Keep strict identity and workspace checks before acting.
- On Codex use reservation evidence and native observations. Its crew roster lists owned handles only. Pass observations explicitly using the session runtime, including independent execution and preview. Never fall back to a Claude command when a Codex session has no crew binding. Never start Claude or its service, write its files or inspect prompts, outputs, environment values or transcripts for capacity.
- **Only if uncovered Claude work remains**, isolate the smallest read-only observation needed in the Claude adapter. Bind the actual participating home to its source. A constant source key and a readable default home are insufficient. Reuse verified process observations for interactive sessions. For background jobs read only identity, name, state and workspace metadata. Check the directory key and full identity. A title alone cannot establish assignment or absence.
- If using undocumented job storage, compare sanitized paired observations with the owning roster across creation, blocking without a process, restart, removal, scratch directories and unfamiliar states. Verify coverage and consistency through admission. Prove missing jobs cannot resume outside admission before subtracting them. A stable listing alone proves neither scope nor completeness. The 31 missing files remain unresolved evidence. A wrong home or partial read without a safe bound holds admission. Preserve a verified single-host path.

### Reserve and select

1. Keep the existing machine lock before the workspace lease. Recheck the index, reservations, capacity evidence and relevant owner at commit. Use `crew/managed-run-capacity.ts`, `crew/worker-authority.ts` and `crew/reservations.ts`. Deduplicate only on matching source, repository, run and job evidence. Count uncertain sends until verified non-start or close-out. Keep unrelated claims out of the count and membership comparison.
2. For targeted execution sends, including terminal and background in `commands/launch.ts`, reserve before placement and dispatch. For an open session or phase-less request on either host, charge once when it takes a specific phase. Release through verified ordinary handoff. Reuse a proven matching attempt. Distinguish independent ownership in the existing store so `ordinary-work.ts` keeps ordinary commands and handoff available. A shared checkout alone grants no authority. No synthetic controller, run or worker turn. Resolve failed takes without leaking a new slot or releasing an uncertain send.
3. In Phase 1 extract the ordinary selection decision around `commands/crew/tick.ts`. Combine outstanding reservations and unresolved launch rows once. Adapt the held-target and busy-lane rules in `crew/managed-tick-picks.ts` before limiting picks, including relaunch and board versus named scope. Keep merge-back dependencies and final delivery held until close-out. Recheck at locked admission.
4. If a reply or run write is lost, retain the target, checkout and slot. Report the hold through tick even when a diagnostic spans lines. Match the original launch key, receipt and exact native turn where applicable. Recover missing run bookkeeping only with proof, then use normal close-out. Never resend on absence. Keep unrelated work eligible within the bound.

### Ordinary records in release A

Ordinary admission uses `crew/ordinary-capacity.ts` at enrollment and in the locked refresh. The optional Claude home and its directory identity belong to the existing machine index. A changed binding invalidates admission. The crew adapter keeps its native roster for job control. Codex obtains read-only Claude job metadata through its session binding for capacity only. The managed recovery path retains its own stricter inventory checks.

An independent assignment uses the `independent/` prefix in the reservation’s run key. It creates no overseer document. The reservation carries the target, checkout and full session identity once bound. An ordinary claim release removes that session’s assignment after release succeeds. Crew assignments stay reserved through verified close-out. Recovery uses the original recorded time when a proved send lacks its launch row.

### Preserve ownership

Use verified process observation from `runtime/claude/managed.ts` and the source-aware decisions in `runtime/session-presence.ts` and `claims/snapshot-status.ts`. Represent incomplete coverage explicitly, including a missing process read, parked continuation or unseen Desktop controller. Preserve unknown ownership without changing ordinary claim formats. Recheck the affected target, tree and original owner before placement, explicit take, takeover, relaunch and cleanup. Preserve a late claim. Never prune unrelated work as a side effect.

Keep run identity stable across a verified same-host controller change. Check the caller separately and compare the original run again after branch preparation. Preserve existing generations and refuse unverified rebinding. Short IDs and historical rows alone cannot authorize report access, stop or removal. Confirm the current job identity before control. Preserve Claude launch, report and close-out for verified jobs.

Keep the [shared admission contract](../codex-runtime-support/technical.md#shared-worker-admission) and [execution limits](../codex-runtime-support/ledger/decision-execution-capacity.md). No age cutoff, history rewrite, second registry, daemon, installer or cached free-slot count.

## 2. One view and one revision

Use the existing `plan` command family from the skills. These interfaces are internal to the agent. The names describe the operation without a key or legend.

```text
plan show <spec> [--phase <id>] [--json]
plan revise <spec> --file <changes.json> [--apply]
```

`show` uses `plan/read-plans.ts` and `plan/state-source.ts`. Joined plans own tasks, dependencies and progress on the board. File plans use their files. Guidance explains intent. Include source freshness, assigned work, blockers, incoming dependencies and approval status. Expand details for affected work only. Never fall back to frozen files when a joined plan is unavailable.

Example of a revision prepared by an agent:

```json
{
  "planVersion": 21,
  "changes": [
    { "moveRemainingTasks": { "fromPhase": "2b", "toPhase": "4a" } },
    { "retirePhase": { "phase": "2b", "replacedBy": "4a", "reason": "Calendar publication moves to 4a" } }
  ],
  "preferredOrder": [
    { "phases": ["1a"] },
    { "phases": ["2a", "4a"] },
    { "phases": ["8b", "1b"] }
  ]
}
```

This is an input to preview. Return the resolved changes with exact source spec, phase, task IDs, wording, state and affected document versions for apply. Freeze the expansion of `moveRemainingTasks` at preview. A tick does not advance `planVersion`, and `moveEdit` treats `from` as a hint. Reject a changed source before calling it. Re-evaluate the combined proposal on refreshed inputs if the original no longer matches. A transfer can still produce a readiness finding. Moving an approval task grants no approval.

- Compile descriptive edits to existing add, task, move, split and set operations. Apply them in memory, validate the final state and return the combined difference by default. Keep `plan apply` creation-only. Extend the existing change and diff logic rather than calling the CLI for each edit. Scope native entry permissions to the same authorized specs and actions as today.
- Save optional `preferredOrder` with the plan. Earlier groups win among eligible work within the same spec. Ties use existing ranking. Omitted phases follow ranked ones. Reject duplicate or unknown IDs. Prioritize an eligible prerequisite of a blocked high-priority item. Preserve hard prerequisites, explicit holds, existing cross-spec priority policy and unchanged behavior when no preference is set. Rank normally, then reorder only the positions already held by that spec. Test interleaved specs to avoid a nontransitive comparison. The live picker must consume the order.
- Retain retired IDs, reason, completed evidence and any successor as history. Exclude retirement from executable phases, new PRs, open counts and shared-file activity. Never infer retirement by title. Require a disposition for every remaining obligation and incoming reference. Redirect only equivalent obligations and preserve deployment requirements. A source transfer does not fulfill the successor. Never silently edit an outside spec, abandon an active claim or regroup a frozen branch.
- Preserve task IDs within a spec. Across specs retain the original identity and show any new destination-local number needed to avoid a collision. Check the mapping at apply. Update references and open gate questions by spec, phase and task together. Preserve attribution and completed evidence. Never transfer approval to changed work.
- Compile one final difference per document. Compare the exact preview inputs, including questions and active claims, on every retry. Submit one checked batch per shared board with one version advance per changed plan. Reject changed inputs and unauthorized scope. A queued revision stays pending and retains its preview conditions through replay. Use existing push evidence for an uncertain result. Read the authoritative tip without local queue overlays before reporting success or publishing guidance. Never replay blindly.
- Use compatible readers on both hosts before writing new fields. Use the existing layout guard where older writers cannot preserve them. Leave untouched plans alone.

### Save and recover

For file plans validate the full result against original contents and publish one scoped Git revision. Sequential file edits can fail partway. Compare before, staged and finished content as in `commands/managed-export.ts`. Resume only known differences, preserving competing edits.

A board update, a file plan and guidance publication have separate commit points. For a mixed transfer, stage the destination with the obligation held, confirm it, retire the source and then enable the destination. Keep at most one executable owner. Refuse before writing if authority or a safe sequence is missing. On interruption report each confirmed side and the exact remaining work. Reconcile from the confirmed result in a fresh session without redoing the transfer.

## 3. One readiness calculation

Extend `ready` with an internal `--overseer` view. Evaluate the current plan or the in-memory result of `plan revise`. Reuse it for creation drafts, review, update and the launch summary. The live launch remains authoritative and refreshes its inputs.

1. Share read-only decisions with Phase 1 and the real crew. Extract the ordinary tick decisions around `pickRows`, including prefilters, pending close-out, relaunch priority, busy lanes and final admission. Have those decisions supply exclusion reasons on request. Distinguish eligible after a slot opens from able to start now. Use `ready/ready-set.ts`, `board/rank.ts`, `crew/pick.ts`, `pr/groups.ts` and `plan/docs/spec-branch-rules.ts`. Include actual ownership, holds, competing assignments, host availability and limits. Avoid registration, synchronization writes, tree creation, reservation or dispatch. If observations are unavailable, label predictions conditional.
2. Trace open prerequisites through delivery groups and deployment waits. Check both suggested independent groups and the actual layout. Walk eligible completions in memory until no further work unlocks. Model approval and external results as conditions, never as facts. Detect cycles through release order, missing owners, task phases the named crew skips and external work it cannot start.
3. Return first picks, the first decisive blocker with its dependency chain, and a small suggested correction. Keep a normal wait distinct from an impossible plan. When file overlap is uncertain, show the paths and affected steps to the agent. Inspect actual edits before changing dependencies. Preserve real exclusions. Recheck the revised plan. Natural-language obligations that cannot be derived from recorded fields need review by the agent.
4. Keep routine output short. Load the relevant conflict guidance only for a finding. Provide detail on request. The check does not change approval, delivery or post-merge behavior.

## 4. Reliable parallel startup and crew monitoring

Use the [ordinary launch and wait paths](phases/phase-4-parallel-worker-startup.md). Maintain one set of decisions for both hosts. Get polling and ownership right first, remove unnecessary work, then use notifications to reduce latency. See [measurements and rejected options](research/phase-4/2026-12-17-startup-and-feedback-recon.md).

Group B owns plan revision and readiness. Group C owns worker pickup, observation and recovery. Isolate C's changes from B's selection work in `commands/crew/tick.ts` and `tick-ports.ts`. Reconcile the shared callers at merge-back. Exercise preview and actual selection against identical inputs after integration. Retain the no-side-effects guarantee for preview.

### Responsibilities

| Owner | Contract |
|---|---|
| `runtime/claude` and `runtime/codex` | Verify host identity. Translate roster, thread, turn, child activity, report and optional wake signals into typed facts. Retain host control and archive operations here. |
| `commands/crew` | Bind the current run and injected readers, clock and host. Let `wait` observe, `tick` decide and orchestrate, and `launch-session` dispatch. Keep `check` consistent with tick's lane and handoff evidence. |
| `crew` | Pure decisions about admission conflicts, observed changes, holds and recovery. Extend `ordinary-picks`, `tick-step` and `close-out` at their existing boundaries. Keep host commands and prose parsing out of the decisions. |
| `claims`, `plan`, `record`, `workspaces`, `publish` | Own the scoped reads, plan validation, atomic files, leases and Git effects. Pass facts upward. These modules never call the scheduler. |

Keep the command layer thin. Extract the claim input reader from `commands/claim.ts`, worker inspection from `native-crew.ts`, and the close-out commit sequence from `tick.ts` before adding behavior there. Pass typed inputs by responsibility. Keep new or changed functions under 50 lines, files under 250, at most four arguments and imports within two layers. Reuse existing dependency injection and typed fixtures. Do not create a parallel dispatcher, registry, daemon or polling framework.

### Admission and pickup

1. Carry a verified worker identity through the ordinary dispatcher. Bind the repository, run generation, launch key, source, session, target and checkout, including the turn, revision, branch and commit where recorded. For Claude resolve the actual job and full session. A path, title, short ID or the `background` flag alone gives no privilege.
2. Keep the existing publish-before-check marker protocol in `workspaces/coordination.ts`. Let crew policy supply a narrow conflict decision in **both** admission orders. Only a verified pickup and another assignment's reserve, bind or receipt may coexist. Initial reservation holds a different target. Binding also requires a distinct canonical checkout. Keep reservation writers serialized. Recheck the exact retained worker row and checkout inside admission. Ignore only unrelated row changes. Treat missing, legacy or ambiguous scope conservatively.
3. Keep writer transitions exclusive. Protect same-target or same-checkout changes, independent release versus retake through the claim write, and the machine lock before reservation admission. Keep atomic per-phase claims and remote arbitration. Retry a fresh observation on a recognized transient claim write before rejecting an inventory. Preserve malformed data refusals. Never replay an entered callback, dispatch or publication.
4. Preserve the verified first turn. Capture the complete command result on the first call and read cut portions from that same result. Reuse the existing linked format for stable local references where safe. Deliver effective board tasks, questions and handoffs including queued edits. Keep mandatory reads and missing-document stops. Share graph inputs within one read. Invalidate on checkout, merge, plan, ownership, question or queue change.
5. Apply project startup gates in their declared order, including before claiming when required. Confirm current placement. Reuse named crew enrollment only with current published settings, a complete writable plan and a matching default-branch banner. Fall back to normal join and repair when needed. Keep board-wide and file-backed paths working.
6. For a joined target, read one effective plan and one worktree list. Derive its layout and activity with `joinedActivity`, PR state, task evidence and branch paths. Reuse `takeRefusal`, liveness and holder rules. Avoid project-wide display inputs, backlog, unrelated sessions' dirty counts and repeated tree listings. Files still need competing workspace copies. Never substitute frozen files for an unreadable board.
7. Separate claim ownership, remote mirror and branch publication results. Reuse a publication only for the same verified remote, ref and commit with the required hook and PR policy satisfied. A best-effort save skips hooks. Preserve lane merge-back, draft and ready PR behavior, offline warnings and changed-HEAD handling. Align both hosts' instructions with the shared command result.

### One active wait

Keep `crew wait` and its current host-specific background invocation. Resolve watched IDs against the run and reservation generation. Use the existing clock and a single outstanding read. Coalesce early wakeups and mark a follow-up read if a signal arrives during a read. Close subscriptions on every exit.

| When | Read and compare |
|---|---|
| Entry and restart | Subscribe where supported, then sample immediately against the last successfully handled state. Surface an existing blocker, missing worker or unresolved completion on first observation. |
| Every 20 seconds by default | Poll the watched workers and inspect scoped local claims, run, reservations, board tracking tip, outbox and relevant file-backed worktree changes. Keep explicit interval overrides. |
| Every 60 seconds by default | Check origin for remote-only board and ownership changes. Share current evidence within the repository when practical. Fetch the changed record and read relevant documents. Keep the existing longer heartbeat for periodic reconciliation. |
| Earlier signal | A supported host notification or a local change can advance the relevant read. Keep independent polling deadlines, including during bursts or disconnects. |

On Codex reuse the verified entry sample. Poll the pinned worker and turn directly during quiet waits. On Claude use one validated roster read for the watched set and preserve `waitingFor`. Keep the full authoritative scan for admission, ownership changes and consequential actions. A Codex wait must never invoke Claude. Use the coalescing rule in `page/refresh.ts` as precedent without importing the page model, server or its five-second network cycle.

Have the host adapter supply a scoped observation or a reason it could not verify one. Keep a pure comparison in `crew/roster.ts` or its sibling. Its results distinguish unchanged, progress, action needed and observation unavailable. The wait handles timing and returns actionable changes to the existing tick. Use the current run's checked write to remember which actionable facts tick has handled, keyed by generation and assignment or question identity. A new attempt, new answer or changed reason is a new fact. Ignore timestamp-only changes. Missing history triggers a current-state check. Never mark an action handled just because the wait returned.

Compare phase and question versions and answers, claims, holds, outstanding delivery and queue state. A task tick leaves `planVersion` unchanged. A local overlay can change without moving the Git tip. Keep the wait read-only, including plan notices and PR synchronization. Refresh routine progress quietly. Return a compact reason when an action becomes possible, a blocker changes, work ends or observation degrades. Compare against the last handled run state to avoid repeated immediate wakes for an unchanged terminal hold. An observation failure never advances that state. Retry transient read failures within the wait, surface sustained loss promptly and recheck on recovery.

### Completion and recovery

Use fresh evidence before acting. Keep published progress separate from queued work. Reuse `completePlan`, the scoped outbox check in `close/board.ts` and the existing question readers. Check all declared phases and question targets, including missing documents. Preserve Phase 2's retirement, transfer and pending-push semantics. Use the same eligibility decisions as Phase 3. Only confirmed, complete progress can satisfy dependencies or end a run. Keep affected work open when observations conflict or cannot be refreshed.

| Evidence | Action |
|---|---|
| Normal worker completion | Require the current job, released claim, clean tree, publication or lane merge, handoff and crew report. Preserve pending PR delivery until its own outcome is confirmed. |
| Verified stop before claiming | Match the original receipt and terminal attempt, establish that no commands or descendants remain active, confirm the refusal occurred before a claim attempt or work, and check unchanged branch, HEAD, working tree, relevant progress and local and remote ownership. Retire only that attempt. |
| Missing proof, uncertain dispatch, changed turn, previous claim or partial work | Hold the target. Report the specific unknown. Never infer non-start from final prose, elapsed time, a clean tree or absence of a current claim. |

For new assignments capture a typed startup result tied to the launch key and original worker. Distinguish a refusal before entering the claim operation from an operation whose result is unknown. If the host cannot prove the former, retain the assignment. For the existing 2.93.6 incident use the complete original turn and recorded checkout evidence. Recheck the full action history for a later effect, including a claim followed by release. Do not fabricate a handoff, resend into a second Codex turn or reinterpret a generic failure as permission to relaunch.

Make retirement restartable in the existing run and reservation records. Persist the exact attempt being retired before irreversible cleanup. Revalidate on restart, verify host retirement, and reconcile the matching launch row and reservation by expected identity. Keep the target protected across the gap. An interrupted cleanup must neither recreate a retired row as a missing receipt nor release a replacement. Once reconciled, return still-eligible work to normal selection and capacity checks. Repeated ticks and a lost replacement reply must never send a duplicate.
