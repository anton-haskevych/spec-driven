# Implementation reference by decision

Follow the relevant section from the [technical overview](technical.md) when working on that decision. This retains detailed invariants, examples and trade-offs outside the common worker brief. Sections 1–2 document the shipped foundations. Sections 3–4 describe planned changes. Check the actual installed version and ordinary caller before editing.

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
- If using undocumented job storage, compare sanitized paired observations with the owning roster across creation, blocking without a process, restart, removal, scratch directories and unfamiliar states. Verify coverage and consistency through admission. Prove missing jobs cannot resume outside admission before subtracting them. A stable listing alone proves neither scope nor completeness. In the original fixture a missing file did not establish that its job had stopped. A wrong home or partial read without a safe bound holds admission. Preserve a verified single-host path.

### Reserve and select

1. Keep the existing machine lock before the workspace lease. Recheck the index, reservations, capacity evidence and relevant owner at commit. Use `crew/managed-run-capacity.ts`, `crew/worker-authority.ts` and `crew/reservations.ts`. Deduplicate only on matching source, repository, run and job evidence. Count uncertain sends until verified non-start or close-out. Keep unrelated claims out of the count and membership comparison.
2. For targeted execution sends, including terminal and background in `commands/launch.ts`, reserve before placement and dispatch. For an open session or phase-less request on either host, charge once when it takes a specific phase. Release through verified ordinary handoff. Reuse a proven matching attempt. Distinguish independent ownership in the existing store so `ordinary-work.ts` keeps ordinary commands and handoff available. A shared checkout alone grants no authority. No synthetic controller, run or worker turn. Resolve failed takes without leaking a new slot or releasing an uncertain send.
3. Use the ordinary selection path in `commands/crew/tick.ts` and `crew/ordinary-picks.ts`. Combine outstanding reservations and unresolved launch rows once. Apply held-target and busy-lane rules before limiting picks, including relaunch and board versus named scope. Keep merge-back dependencies and final delivery held until close-out. Recheck at locked admission.
4. If a reply or run write is lost, retain the target, checkout and slot. Report the hold through tick even when a diagnostic spans lines. Match the original launch key, receipt and exact native turn where applicable. Recover missing run bookkeeping only with proof, then use normal close-out. Never resend on absence. Keep unrelated work eligible within the bound.

### Ordinary records in release A

Ordinary admission uses `crew/ordinary-capacity.ts` at enrollment and in the locked refresh. The optional Claude home and its directory identity belong to the existing machine index. A changed binding invalidates admission. The crew adapter keeps its native roster for job control. Codex obtains read-only Claude job metadata through its session binding for capacity only. The managed recovery path retains its own stricter inventory checks.

An independent assignment uses the `independent/` prefix in the reservation’s run key. It creates no overseer document. The reservation carries the target, checkout and full session identity once bound. An ordinary claim release removes that session’s assignment after release succeeds. Crew assignments stay reserved through verified close-out. Recovery uses the original recorded time when a proved send lacks its launch row.

### Preserve ownership

Use verified process observation from `runtime/claude/managed.ts` and the source-aware decisions in `runtime/session-presence.ts` and `claims/snapshot-status.ts`. Represent incomplete coverage explicitly, including a missing process read, parked continuation or unseen Desktop controller. Preserve unknown ownership without changing ordinary claim formats. Recheck the affected target, tree and original owner before placement, explicit take, takeover, relaunch and cleanup. Preserve a late claim. Never prune unrelated work as a side effect.

Keep run identity stable across a verified same-host controller change. Check the caller separately and compare the original run again after branch preparation. Preserve existing generations and refuse unverified rebinding. Short IDs and historical rows alone cannot authorize report access, stop or removal. Confirm the current job identity before control. Preserve Claude launch, report and close-out for verified jobs.

Keep the [shared admission contract](../codex-runtime-support/technical.md#shared-worker-admission) and [execution limits](../codex-runtime-support/ledger/decision-execution-capacity.md). No age cutoff, history rewrite, second registry, daemon, installer or cached free-slot count.

## 2. One view and one revision

Use the existing `plan` commands from the skills. Keep the mechanics inside the workflow. A single request can revise a plan without repeated manual board edits.

```text
plan show <spec> [--phase <id>] [--json]
plan revise <spec> --file <changes.json> [--apply]
```

`show` uses `plan/read-plans.ts` and `plan/state-source.ts`. Joined plans own tasks, dependencies and progress on the board. File plans use their files. Guidance explains intent. Include source freshness, assigned work, blockers, incoming dependencies and approval status. Expand details for affected work only. Never fall back to frozen files when a joined plan is unavailable.

An agent can prepare a revision like this one.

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

For the shipped mixed transfer, prepare file changes locally and publish the branch and board together with their expected parents. Keep the transfer unconfirmed if the remote cannot update both atomically. Confirm the exact revision on origin before reconciling the checkout. Guidance outside the revision still needs publication. Preserve one executable owner across retries. See [the recovery decision](ledger/decision-revision-recovery.md).

## 3. One readiness calculation

Use a shared read-only decision inside existing readiness and revision flows. Evaluate the current plan or the in-memory result of `plan revise`. Reuse it for creation drafts, review, update and the launch summary. Give the agent the answer directly. Avoid another tool, mandatory invocation or scheduler. The live launch remains authoritative and refreshes its inputs.

1. Share read-only decisions with Phase 1 and the real crew. Extract the ordinary tick decisions around `pickRows`, including prefilters, pending close-out, relaunch priority, busy lanes and final admission. Have those decisions supply exclusion reasons on request. Distinguish eligible after a slot opens from able to start now. Use `ready/ready-set.ts`, `board/rank.ts`, `crew/pick.ts`, `pr/groups.ts` and `plan/docs/spec-branch-rules.ts`. Include actual ownership, holds, competing assignments, host availability and limits. Avoid registration, synchronization writes, tree creation, reservation or dispatch. If observations are unavailable, label predictions conditional.
2. Trace open prerequisites through delivery groups and deployment waits. Check both suggested independent groups and the actual layout. Walk eligible completions in memory until no further work unlocks. Model approval and external results as conditions, never as facts. Detect cycles through release order, missing owners, task phases the named crew skips and external work it cannot start.
3. Return first picks, the first decisive blocker with its dependency chain, and a small suggested correction. Keep a normal wait distinct from an impossible plan. When file overlap is uncertain, show the paths and affected steps to the agent. Inspect actual edits before changing dependencies. Preserve real exclusions. Recheck the revised plan. Natural-language obligations that cannot be derived from recorded fields need review by the agent.
4. Keep routine output short. Load the relevant conflict guidance only for a finding. Provide detail on request. The check does not change approval, delivery or post-merge behavior.

This plan exercises the distinction. The graph admits 4a and 3 independently. With one free worker, use the saved order and pick 4a. With two and both lanes free, also pick 3. A retained B assignment may prevent that second choice. C chooses 4b before 4c, then 4e before 4c. A truly blocked preference yields to eligible work. Dependency depth alone cannot predict a launch. Compare the actual filter and ranking order, including retired 4f, incomplete inputs, the phase task view and the PR layout.

## 4. Reliable parallel startup and crew monitoring

Use the [ordinary launch and wait paths](phases/phase-4-parallel-worker-startup.md). Maintain one set of decisions for both hosts. Prioritize correct pickup, recovery and polling. Then simplify context and claim reads. Polling is the complete active design. Keep event subscriptions in [deferred 4f](phases/phase-4f-wake-the-wait-early-on-relevant-changes.md). See [measurements and rejected options](research/phase-4/2026-12-17-startup-and-feedback-recon.md).

Group B owns plan revision and readiness. Group C owns worker pickup, observation and recovery. Isolate C's changes from B's selection work in `commands/crew/tick.ts` and `tick-ports.ts`. Reconcile the shared callers at merge-back. Exercise preview and actual selection against identical inputs after integration. Retain the no-side-effects guarantee for preview.

### Responsibilities

| Owner | Contract |
|---|---|
| `runtime/claude` and `runtime/codex` | Verify host identity. Translate roster, thread, turn, child activity and reports into typed facts. Keep host-specific control here. Codex archival has no role in deciding ownership. |
| `commands/crew` | Bind the current run and injected readers, clock and host. Let `wait` observe, `tick` decide and orchestrate, and `launch-session` dispatch. Keep `check` consistent with tick's lane and handoff evidence. |
| `crew` | Pure decisions about admission conflicts, observed changes, holds and recovery. Extend `ordinary-picks`, `tick-step` and `close-out` at their existing boundaries. Keep host commands and prose parsing out of the decisions. |
| `claims`, `plan`, `record`, `workspaces`, `publish` | Own the scoped reads, plan validation, atomic files, leases and Git effects. Pass facts upward. These modules never call the scheduler. |

Keep the command layer thin. Separate claim inputs, worker inspection and close-out from their callers when that removes duplication or isolates a decision. Prefer deleting obsolete branches to moving them into new helpers. Pass typed inputs by responsibility. Keep new or changed functions under 50 lines, files under 250, at most four arguments and imports within two layers. Reuse existing dependency injection and typed fixtures. Do not create a parallel dispatcher, registry, daemon or polling framework.

### Admission and pickup

1. Carry a verified worker identity through the ordinary dispatcher. Bind the repository, run generation, launch key, source, session, target and checkout, including the turn, revision, branch and commit where recorded. For Claude resolve the actual job and full session. A path, title, short ID or the `background` flag alone gives no privilege.
2. Keep the existing publish-before-check marker protocol in `workspaces/coordination.ts`. Let crew policy supply a narrow conflict decision in **both** admission orders. Only a verified pickup and another assignment's reserve, bind or receipt may coexist. Initial reservation holds a different target. Binding also requires a distinct canonical checkout. Keep reservation writers serialized. Recheck the exact retained worker row and checkout inside admission. Ignore only unrelated row changes. Treat missing, legacy or ambiguous scope conservatively.
3. Keep writer transitions exclusive. Protect same-target or same-checkout changes, independent release versus retake through the claim write, and the machine lock before reservation admission. Keep atomic per-phase claims and remote arbitration. Retry a fresh observation on a recognized transient claim write before rejecting an inventory. Preserve malformed data refusals. Never replay an entered callback, dispatch or publication.
4. Preserve the verified launch turn. Pass a pre-claim refusal back as a distinct result using the current assignment. Retry a known temporary collision only before entering an operation, with fresh scope. Never infer a safe retry from an exception after entry. See [completion and recovery](#completion-and-recovery).
5. Apply project startup gates in their declared order, including before claiming when required. Confirm current placement. Reuse named crew enrollment only with current published settings, a complete writable plan and a matching default-branch banner. Fall back to normal join and repair when needed. Keep board-wide and file-backed paths working.
6. For a joined target, read one effective plan and one worktree list. Derive its layout and activity with `joinedActivity`, PR state, task evidence and branch paths. Reuse `takeRefusal`, liveness and holder rules. Avoid project-wide display inputs, backlog, unrelated sessions' dirty counts and repeated tree listings. Files still need competing workspace copies. Never substitute frozen files for an unreadable board.
7. In `ordinary-crew.ts`, separate current caller verification from `host.refresh()` across all registered repositories. Verify the caller on every protected operation. Gate lookup and quiet waits do not need unrelated terminal history. Retain a full authoritative check for admission, capacity, ownership changes and close-out where relevant.
8. Separate claim ownership, remote mirror and branch publication results. Reuse a publication only for the same verified remote, ref and commit with the required hook and PR policy satisfied. A best-effort save skips hooks. Preserve lane merge-back, draft and ready PR behavior, offline warnings and changed-HEAD handling. Align both hosts' instructions with the shared command result.

### Worker context

One complete, relevant introduction per fresh assignment. The current `inlineReferences` choice affects the map, guide, stable documents and live notes at once. Separate what the worker can read from disk from what only the effective board can supply. Changing the renderer alone leaves the blanket reread in `resume.md` Stage B. Align it with `execute.md`, `native-entry.md`, `crew-brief.md` and both host paths. See the [measured replay](research/phase-4/2026-12-17-worker-brief-and-recovery.md).

| Material | Delivery |
|---|---|
| Immediate decisions | Show the assigned target, current source and status, goal, live tasks with IDs and evidence, real blockers, relevant settings, gate kind and authority, next action and required safety constraints. Avoid listing unrelated waiting phases. |
| Handoffs | Preserve effective own, group and legacy notes, relevant predecessor decisions, parks, questions, answers and queued edits. A file pointer only recovers local prose for a joined plan. Never lose a predecessor by disabling all inline references. |
| Stable documents | Reuse the existing loader and section links. Supply applicable code-map coordination rows, scoped decisions, playbooks and mandatory rules. Follow the relevant design and technical sections. Read the whole source whenever required, scope is broad or coverage is uncertain. Keep full delivery for workers that lack independent file access. |
| Lessons and reviews | Recall lessons against actual edit paths and refresh when scope expands. Preserve required decisions and independent recon, preflight, council, tests and gates. Share current evidence and locations across steps. Remove repeated setup prose and duplicate reports. |

Retain one complete result before a host can shorten its display. Read omitted portions from that same result or a verified equivalent source. Keep task lists and handoffs recoverable as whole units. Both tags can survive a missing middle. Preserve explicit coverage and stop only for unresolved required content. Avoid an arbitrary token budget, automatic summarization, a second index or a persistent cache. A worker should never rerun initialization just to retrieve more text.

Within a turn reuse unchanged inputs. Share the graph between context and doctor for one read. On a merge, placement change, new answer, changed owner, progress or queue update, refresh affected facts and check their sources again. The same phase ID or plan version alone cannot prove freshness. A fresh session needs its own current brief. Measure the first read and follow-up reads together.

### One active wait

Keep `crew wait` and its current host-specific background invocation. Resolve watched IDs against the run and reservation generation. Use the existing clock and a single outstanding read. Task 4.6 owns actionable changes and completion. Task 4.7 owns the polling cadence under 4e.

| When | Read and compare |
|---|---|
| Entry and restart | Sample immediately against the last successfully handled state. Surface an existing blocker, missing worker or unresolved completion on first observation. |
| Every 20 seconds by default | Poll the watched workers and inspect scoped local claims, run, reservations, board tracking tip, outbox and relevant file-backed worktree changes. Keep explicit interval overrides. |
| Every 60 seconds by default | Check origin for remote-only board and ownership changes. Share current evidence within the repository when practical. Fetch the changed record and read relevant documents. Keep the existing longer heartbeat for periodic reconciliation. |

On Codex reuse the verified entry sample. Poll the pinned worker and turn directly during quiet waits. On Claude use one validated roster read for the watched set and preserve `waitingFor`. Keep the full authoritative scan for admission, ownership changes and consequential actions. A Codex wait must never invoke Claude.

Have the host adapter supply a scoped observation or a reason it could not verify one. Keep a pure comparison in `crew/roster.ts` or its sibling. Its results distinguish unchanged, progress, action needed and observation unavailable. The wait handles timing and returns actionable changes to the existing tick. Use the current run's checked write to remember which actionable facts tick has handled, keyed by generation and assignment or question identity. A new attempt, new answer or changed reason is a new fact. Ignore timestamp-only changes. Missing history triggers a current-state check. Never mark an action handled just because the wait returned.

Compare phase and question versions and answers, claims, holds, outstanding delivery and queue state. A task tick leaves `planVersion` unchanged. A local overlay can change without moving the Git tip. Keep the wait read-only, including plan notices and PR synchronization. Refresh routine progress quietly. Return a compact reason when an action becomes possible, a blocker changes, work ends or observation degrades. Compare against the last handled run state to avoid repeated immediate wakes for an unchanged terminal hold. An observation failure never advances that state. Retry transient read failures within the wait, surface sustained loss promptly and recheck on recovery.

### Completion and recovery

Use fresh evidence before acting. Keep published progress separate from queued work. Reuse `completePlan`, the scoped outbox check in `close/board.ts` and the existing question readers. Check all declared phases and question targets, including missing documents. Preserve Phase 2's retirement, transfer and pending-push semantics. Use the same eligibility decisions as Phase 3. Only confirmed, complete progress can satisfy dependencies or end a run. Keep affected work open when observations conflict or cannot be refreshed.

**Separate assignment, work and chat lifetime.** The verified first input binds a worker. A later instruction in the same turn can correct the work without changing that binding or approving a gate. Use the original source, run, launch key, session, turn, scope and checkout. Recheck actual ownership before actions. Keep strict input verification at dispatch and for other restricted operations. A different root, turn or assignment remains a conflict. Distinguish that from a missing host observation or a malformed report.

| Evidence | Automatic action inside the ordinary tick |
|---|---|
| Active worker | Keep its assignment and slot. Continue independent work. |
| Confirmed stop before claiming | Verify the original terminal attempt, no claim attempt or other effects, no surviving writer, unchanged relevant branch, checkout, HEAD and progress, and clear local and remote ownership. Retire just that attempt without requiring a handoff. Schedule one fresh worker if eligible. |
| Verified handoff | Confirm released claim, saved handoff and crew result, clean checkout, publication to the required destination and no outstanding writer. In a lane, check the recorded commit reached the spec branch. Release the slot. If work remains, let a fresh eligible worker continue from the checkpoint. Keep PR delivery pending until confirmed. |
| Interrupted with work | Preserve local edits, unpublished commits, task evidence, questions and the checkout. Resume from the last verified boundary through the ordinary ownership path when the old writer is known to have stopped and continuation is safe. Hold a live or unresolved claim. Never treat partial work as a failed start. |
| Unknown send, conflicting identity, unresolved side effect or inaccessible evidence | Recheck the original receipt. Protect the affected assignment. Report the missing fact once. Never resend blindly, invent a handoff, take over another owner or replay an outward action. |

**Unloaded sessions.** Capture worker and helper shutdown evidence at the normal handoff while it can be observed. Reuse it with the corresponding completed turn and published work when the chat later unloads. For older jobs use independent evidence of termination, including command and descendant activity. An unavailable terminal list alone proves neither a running process nor safe shutdown. An idle chat, a missing process, elapsed time or an absent claim alone cannot release work. Remove mandatory Codex archive, archive readback and descendant archive checks from ordinary release. Leave the conversation in history. Preserve Claude's established cleanup behavior. Keep the useful reason if a read fails instead of labeling every exception an identity change.

**Interrupted bookkeeping.** For new launches distinguish a known pre-claim refusal from an uncertain claim using the existing attempt record. For legacy 1a check the complete original turn for later effects, including a possible claim followed by release. A second turn to the same worker cannot repair it. Do not repeat a full transcript audit on every ordinary poll.

Use the existing checked reservation and run writes. Make retirement restartable across the reservation change and launch row update. Preserve the target during the gap, revalidate the exact attempt on restart, reconcile only its matching row and retain the log. Never release a successor, recreate a retired attempt or free the same slot twice. Re-enter normal selection with fresh eligibility, pause, approval and capacity checks. A repeated tick or lost replacement reply must never duplicate the send. Expose no extra repair commands to the model.
