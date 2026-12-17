# Implementation contracts

All tool paths start at `skills/spec/tools/`. Keep shared policy in the existing shared handlers. Host adapters supply evidence and perform their own launches. See [the failure trace](research/2026-12-16-wave-1-crew-startup.md), [the ownership probes](research/2026-12-16-wave-2-ownership-and-slots.md) and [the installed reproduction](research/2026-12-16-wave-3-compatibility.md).

## 1. Count current work, preserve history

### Decision for old Claude launches

**Start from the current job inventory and outstanding reservations.** Match historical rows to that inventory to recover the owning run and protect the target. Remove the requirement that every line in every old run resolve to a job. Never infer that a phase finished, a claim expired or a checkout is free from this count.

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

1. **Lookup.** In `runtime/codex/ordinary-crew.ts`, read owned checkout-bound handles directly from validated reservation files in the current and registered Git common directories. Use `crew/reservations-document.ts`. Read runs only where needed using the naming rules in `crew/deps.ts`. Ignore arbitrary supporting documents. Reject a symlink, malformed content or wrong type at an actual operational path. Leave strict recovery and writer checks intact.
2. **Claude caller.** Reuse the native roster from `sessions/agents.ts`. For counting, a missing checkout on an identifiable blocked job costs a slot. Avoid trying to resolve every old directory through Git. Keep strict identity and path checks before acting on a job. Preserve Claude's existing launch, reporting, stop and close-out behavior.
3. **Codex caller.** Keep the existing native roster. For a participating Claude installation, use a small read-only projection of the selected Claude home. Combine the existing verified process reader with the local background job inventory. Codex must never execute Claude, start its service, write its files or read prompts, outputs, environment values or transcripts to make this decision.
4. **Supported inventory.** Isolate the undocumented disk layout in one Claude adapter. Enumerate the actual jobs root under the selected home, read only job identity, name, state and workspace metadata from the per-job state records, and cross-check the job key with the containing directory. Match the full session identity where available. Inspect live interactive assignments with `loadSessionProcesses` and `verifySessionProcesses`. Reuse the title parser. Deduplicate only on consistent identity. Count a possible execution conservatively when its state is unclear. An exact bound of one costs one slot. A job in an unknown location never authorizes use of that location.
5. **Proof of coverage.** Support a disk layout only after comparing a paired, sanitized capture with the owning host's complete roster for that version, including blocked jobs without processes, removed jobs, scratch-only directories and unfamiliar states. Keep the fixture local to tests. A stable listing alone cannot certify a new layout. Require the correct home, supported shape, readable listing and consistent identity set through the reservation check. No per-entry absence inference on incomplete reads. An unrecognized layout, partial home or unstable read with no safe upper bound yields a precise hold. Never treat missing peer data as an empty roster. A verified single-host installation needs no peer.
6. **Scope.** Use the same normalized occupancy at initial automatic enrollment and later admissions. Register actual sources using the existing index. Reconcile earlier jobs at first use under the [compatible writer agreement](../codex-runtime-support/ledger/decision-compatible-writers.md). Missing evidence for a previously bound repository remains recovery. A preexisting Claude row alone does not demand migration. A current uncertain dispatch, missing native receipt, identity conflict or protected reservation must never be downgraded to history.

The disk projection is the only new source adapter proposed. It needs release evidence because there is no supported Claude roster call from Codex. The old [probe](../oversee-crew-spec/research/phase-1/2026-10-12-1.0-probes.md) showed that PID absence is insufficient. Use a Claude-side capture for compatibility testing, never a new user step or a second job registry. If the projection undercounts the native roster, the release fails that test. Do not relax the rule to get a green startup.

### Where decisions belong

- Keep the shared machine lock and workspace lease in `crew/managed-run-capacity.ts` and `crew/reservations.ts`. Recheck capacity at the existing commit fence. Count reservations first, then unmatched current jobs from both hosts. Use the same decision for normal starts and relaunches. Cover the older direct background route in `commands/launch.ts` so a competing supported start cannot race the last slot. Preserve its existing caller interface.
- Keep current-run entries for assignment, close-out and merge-back dependencies. Match reservations to receipts by source, repository, run and job identity. No short ID alone may assert ownership. Reuse the existing reservation transitions. A lost response retains its slot and checkout until reconciled. Never resend because the roster is empty.
- Keep writer compatibility checks. Remove unrelated valid claims from slot math and the requirement to register a host just because it wrote a claim. Recheck the actual target, tree, controller and owner at the existing write boundaries, including explicit placement, takeover, relaunch and cleanup. A failed process lookup or absent peer view means unknown ownership. Preserve a newly arrived claim. Do not prune unrelated work as a side effect.
- No history rewrite, age cutoff, private installer, new daemon, policy exception or cache of free slots. Keep the [shared admission contract](../codex-runtime-support/technical.md#shared-worker-admission) and [execution limits](../codex-runtime-support/ledger/decision-execution-capacity.md).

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

The example illustrates the edit contract. A transfer can still produce a readiness finding. Moving an approval task grants no approval.

- Compile descriptive edits to existing add, task, move, split and set operations. Apply them in memory, validate the final state and return the combined difference by default. Keep `plan apply` creation-only. Extend the existing change and diff logic rather than calling the CLI for each edit. Scope native entry permissions to the same authorized specs and actions as today.
- Save optional `preferredOrder` with the plan. Earlier groups win among eligible work within the same spec. Ties use existing ranking. Omitted phases follow ranked ones. Reject duplicate or unknown IDs. Prioritize an eligible prerequisite of a blocked high-priority item. Preserve hard prerequisites, explicit holds, existing cross-spec priority policy and unchanged behavior when no preference is set. The live picker must consume the order.
- Retain retired IDs, reason, completed evidence and any successor as history. Exclude retirement from executable phases, new PRs, open counts and shared-file activity. Never infer retirement by title. Require a disposition for every remaining obligation and incoming reference. Redirect only equivalent obligations and preserve deployment requirements. A source transfer does not fulfill the successor. Never silently edit an outside spec, abandon an active claim or regroup a frozen branch.
- Use existing version and document comparisons, including tasks, questions and claims that can change without a new plan version. On apply, re-read and validate affected records. Write one checked board batch with one version advance per changed plan. Preserve task IDs and reject collisions. Refuse a partial batch, unauthorized target or changed input. Reconcile lost acknowledgement by reading back the intended result. Never blindly replay.
- Use compatible readers on both hosts before writing new fields. Use the existing layout guard for changes older writers cannot preserve. Leave untouched plans alone. For file-backed plans use the same semantics through the file writer and scoped Git changes. A board write and prose publication are separate. Return the precise guidance files or related plans still owed and resume from the confirmed result. Never report reconciliation until both agree.

## 3. One readiness calculation

Extend `ready` with an internal `--overseer` view. Evaluate the current plan or the in-memory result of `plan revise`. Reuse it for creation drafts, review, update and the launch summary. The live launch remains authoritative and refreshes its inputs.

1. Share read-only decisions with Phase 1 and the real crew. Use `ready/ready-set.ts`, `board/rank.ts`, `crew/pick.ts`, `pr/groups.ts` and `plan/docs/spec-branch-rules.ts`. Include actual ownership, holds, competing assignments, host availability and limits. Avoid registration, synchronization writes, tree creation, reservation or dispatch. If observations are unavailable, label predictions conditional.
2. Trace open prerequisites through delivery groups and deployment waits. Check both suggested independent groups and the actual layout. Walk eligible completions in memory until no further work unlocks. Model approval and external results as conditions, never as facts. Detect cycles through release order, missing owners, task phases the named crew skips and external work it cannot start.
3. Return first picks, the first decisive blocker with its dependency chain, and a small suggested correction. Keep a normal wait distinct from an impossible plan. When file overlap is uncertain, show the paths and affected steps to the agent. Inspect actual edits before changing dependencies. Preserve real exclusions. Recheck the revised plan. Natural-language obligations that cannot be derived from recorded fields need review by the agent.
4. Keep routine output short. Load the relevant conflict guidance only for a finding. Provide detail on request. The check does not change approval, delivery or post-merge behavior.
