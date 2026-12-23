# Technical contract

Scope is the existing named crew on a published plan, on both ordinary hosts. The shared planning rules also apply to file specs. File-only and whole-board execution keep their current PR behavior. New names below describe internal contracts to implement. The current baseline is in [opening](research/2026-12-20-wave-1-opening.md), [handoffs](research/2026-12-20-wave-2-phase-evidence.md), [continuation](research/2026-12-20-wave-3-wait-and-resume.md) and [startup](research/2026-12-20-wave-4-overseer-startup.md).

## 1. Make the release order executable

A phase is complete when its implementation and pre-release deliverables are published. A task that depends on **this change** reaching the default branch, a published package or a deployment cannot gate its own release. Keep pre-release tests in the implementation or its existing PR checks. Preserve the roles of design and outward approvals.

### Represent the actual prerequisite

| Input | Satisfied by | Insufficient |
|---|---|---|
| Existing `needs` | Completed work and normal crew close-out | A worker's final sentence |
| New `needs-merged` in files, `needsMerged` on the board | Named producer's delivered work verified on the intended default branch | Completed tasks, green checks, a prior PR for the same lane, or a closed PR |
| Existing `needs-deployed` | Completed producer and verified deployment marker for the required work | A merge or an approval |
| Existing `same-files-as` | Shared edit order and publication evidence | Treating a scheduling preference as a logical dependency |

Use the same reference grammar and optional list semantics as the existing edges. A merge prerequisite is for an identified code producer. Unresolved, retired or ambiguous references must say which producer needs attention. An installed-version check still verifies the actual installed revision once the merge permits starting it. Keep extra release conditions in the assigned check. Never infer deployment from installation or merge.

Carry the new edge through parsing, plan creation, edit, split, export, file-to-board join, phase marks, revision preview, readiness and the worker pack. Preserve it when changing unrelated fields. A missing list means no merge wait. For older records lacking exact phase attribution, require independently confirmed coverage of the producer before satisfying this edge. Phase 1 can use a confirmed single delivery with verified membership. Phase 3 extends the same reader to repeated deliveries.

A pure post-release check has an outcome and evidence, no PR of its own. Use a non-code phase with a release prerequisite, outside the producer's PR. Route it to the overseer and named release owner for the normal evidence-bearing task workflow after the prerequisite. Do not leave it on a generic human-task list or allocate a code worker for it. Preserve ordinary non-code behavior for other work. New code required by that check belongs to a subsequent code phase. If a code consumer also waits for a release, ensure that its own release can follow the producer independently.

For A, capture the single producer's task IDs and published commits against the exact PR head when submitted. Check the repository, base, merged head and merge commit on the default branch. Reuse the membership fields below in B. For legacy work, reconstruct only proven coverage. Neither a green held delivery nor a new task completed after that snapshot satisfies the merge wait. Retain ordinary final hold behavior.

Use one traversal for equivalent prerequisite lists in both directions, including revision redirects, park propagation, concurrent edit scope, publication checks and targeted admission. Keep completion, merge and deployment tests distinct. Supply the same proposed independent groups to order suggestions, both readiness previews, start validation and the first pick. After start the recorded layout wins.

Route follow-up evidence through the authorized release owner's ordinary update with the task ID and observed result. The overseer tracks the wait and reads back publication. It cannot tick on the owner's behalf by virtue of controlling the crew. Show the missing authority or evidence if the owner cannot proceed.

In A, let the running controller use its existing bounded board wait with no jobs when an identified release follow-up is outstanding. Recheck before sleeping so a just-published result is seen. A published completion or deployment wakes ordinary scheduling. A timeout only triggers observation. Keep user pauses and ownership checks. B extends that wait to changes visible only on GitHub: one function reads the PR and records what it saw on the board, and the wait wakes on the board.

### Detection and repair

Extend `ready/delivery.ts` so the existing order display, proposed plan, and real scheduler share a structured decision. Inputs are the relevant published phases and tasks, candidate or active layout, producer PR evidence, assignments, parks and user holds. Output distinguishes a feasible order, a legitimate wait, an unknown fact and a cycle with ordered steps, responsible phases and implicated release. Keep unrelated picks. Walk from every unfinished phase, including later work while earlier phases are runnable. Use spec-qualified IDs, follow known cross-spec references and report an unavailable neighbor as unknown. Never edit another spec implicitly.

1. Before the initial layout is frozen, inspect the proposed ship-alone set and actual groups. Reuse existing order and graph data. On an existing run, read the recorded layout and preserved holds before placing work. A transfer never resets the layout.
2. The overseer reads the phase goals, open tasks and release instructions for dependencies hidden in prose. A wording clue invites inspection, never an automatic edit or rejection. Compare “test against a remote preview” with “verify the version published from this PR.” For uncertain dependencies use a fresh read-only agent with the actual sequence and acceptance criteria. No standing new reviewer, phase-count threshold or preferred worker count.
3. On a new relevant plan revision, changed wording, changed layout, new blocker or handoff, reassess affected work before refill and at final targeted dispatch. Use actual task and edge inputs. A human-readable change notice can omit them. Keep ordinary local reads local. Avoid per-tick model calls or remote reads for unrelated specs.
4. For an unambiguous repair preview a single revision. Keep completed task IDs, evidence and ownership. Leave implementation tests in place, separate only outstanding release-bound checks into the next available lettered phase, and retarget waits according to what consumers need. If proof already has a suitable follow-up, reuse it. Require no new user turn for a mechanical correction within scope.
5. During fresh setup use the same named setup ownership check as start. Check for an existing owner immediately before any write. Once running use `crew direct` with the current controller. Extend only the single-spec plan preview and protected apply path for this correction. Both hosts must verify the selected spec, authority, exact preview and affected assignments. Do not grant workers generic plan writes or require a nonexistent pre-start controller. Re-read the published result and recalculate eligibility. A failed preview writes nothing. A lost acknowledgement reconciles the same preview.
6. Retain every approval. A pending task question can follow its unchanged task and gate in the same revision. Permit moving a last outward gate only with a proven one-to-one move of the obligation, gate kind, task identity, pending question and affected consumers. Preserve order relative to the operation requiring it. Never move an answered approval to a new scope. Preserve phase-level decisions or stop when their owner would become ambiguous. Reject low-level edits that would strand a question. Skip conflicted assignments until their handoff. Keep unrelated lanes available.
7. Trace the corrected graph again. If the producer and consumer still share a release, use an existing valid independent group before initial setup, or keep the specific obstacle visible. Preserve a frozen layout. Phase 1 cannot use the future early-opening path. Once phase 4 exists the overseer can identify a feasible interim release and act on an actual request.

Bind the overseer's inspection to the affected task wording, edges, layout and blocker evidence. If these change between inspection and dispatch, defer those picks in that same tick and return the changed inputs for inspection. Revalidate at placement, including targeted launches. A notice printed after refill arrives too late. Reuse unchanged decisions and continue unrelated picks.

When accepting a completion, compare the intended task, meaning, evidence kind, approval and active prerequisite with the current obligation. Check before a queued push and again when applying at the latest tip. A moved ID can still identify the task, but old commit evidence cannot satisfy a newly separated release check. Preserve incompatible queued work for reconciliation. Keep unchanged retries idempotent.

Preserve deployed phases under individual edits and protected revisions alike. Put new work after deployment in a successor and retarget only affected consumers. Surface existing contradictions such as an open task under a deployment date. Keep the historical evidence and withhold dependent credit until reconciled.

## 2. Establish the exact release contents

A new decision reads a coherent published plan and a pinned Git comparison. Return one of **eligible**, **blocked** with phase and reason, **nothing new** or **reconcile** with the known PR or uncertain attempt. This decision has no GitHub write, task edit or branch reset. Normal final delivery remains the default.

| Fact | Required interpretation |
|---|---|
| Complete, published, covered by this candidate and absent from prior deliveries | Include the phase, its task identities and its changes |
| Unstarted, no contribution or worker | Leave it open |
| Partial handoff, unfinished implementation, unpushed work, unresolved writer or unexplained difference | Block the whole candidate. Preserve work and identify the gap |
| Prior delivery or independent group | Keep its history. Do not credit or describe it again |
| Later gated action with no work in the diff | Keep its approval and downstream waits open. Confirm the completed part has a real phase boundary before proceeding |

Inspect **all** phases and assignments before projecting the PR list. Never filter out unfinished phases before checking blockers. Do not require the whole spec to be done. Exclude unrelated approval questions only when their scope is established and cannot affect this release. If a phase mixes done and future tasks, apply the safe correction from phase 1 where genuinely separable. A partial implementation cannot become “unstarted” through a rename, split, dropped checkbox or a missing workspace.

When a launch is closed (`crew/settle-launch.ts`), save on the phase record: phase, task IDs, initial commit, published lane tip and integrated tip, and whether the work was complete. Include a park before the first tick. Keep it independent of local checkout paths. No full repository scan on each tick.

The write is a plan operation keyed by the assignment, so repeating it changes nothing and it can be planned again on a newer record. It never keeps a worker, slot, claim or folder. If it fails, the worker still closes and the next tick tries again from the commits. Until it is on the remote, the release check answers **reconcile** and names the gap. The check reads published documents only, never queued changes.

For an explicit release, pin the repository, default branch and tip, integration branch and tip, merge base, affected plan versions and relevant record identities. Compare the complete proposed diff with proven contributions since the previous release. Account for merge-only resolutions, renames, deletes, modes, docs already on main, docs still unique to the branch, work after the last tick and unrelated commits. Use Git objects and NUL-safe path reads. A list of files or commit messages alone cannot prove content. Establish both directions, every included change is present and every effective candidate change is accounted for.

For older or pruned runs, recover evidence from the published board history, checked commits, lane and integration ancestry, earlier PR heads, handoffs and actual diffs. Avoid a blanket migration or dependence on an old folder. If history cannot resolve a change, name the paths and responsible work for reconciliation. Keep unrelated work and dirty checkouts intact. Re-evaluate after correction. Do not cherry-pick a subset for release.

## 3. Credit work once and recover the next destination

### Durable facts

Keep the board as the shared source of truth. Extend the typed readers, writers and validators together. Use optional data on existing documents. Avoid inventing a second PR state machine.

| Location | New information | Lifetime |
|---|---|---|
| Phase publication evidence | Assignment identity, task IDs, start, lane and integration commits, completion at handoff | Retain across retirement. Never discard an unresolved earlier contribution when another worker takes over. |
| Default PR document, optional `delivery` | Existing run identity, release intent, base ref and commit, reviewed head, plan revision, included phase IDs with their completed task IDs and proven commits | Persist the selection before any possible open. Bind the returned PR number to this attempt. Refresh check evidence after a legitimate fix. |
| Archived integration PR | Exact membership, reviewed head, number, merge commit, method when known and time | Preserve on continuation. Resolve historical work from these memberships. Never treat an archive as a current lane. |
| Default PR document, while a release is wanted | The pending request, who asked, and the hold | On the board, so takeover, restart and the other app find it. The run file holds nothing about it. Reconcile with GitHub before acting. User pause and review hold remain independent. |

Use existing PR fields where they already carry identity. Never store credentials, customer evidence, raw transcripts or machine-specific paths in shared release facts. Preserve unrelated extensions when updating documents. Clear only the previous attempt's fields on a new delivery. Reject invalid or contradictory active data for this spec without preventing unrelated reads.

### Identity and transitions

- Resolve the assigned PR using repository, number, expected base, current layout and exact head. Support both `feat/<spec>` and `crew/<spec>-<suffix>`. A number or shared commit alone cannot choose among different PRs. A confirmed rename of the same PR must still be supported. A linked lane, independent PR or archived PR cannot take over the current release.
- Send the same observed-merge transition through numbered commands and external board sightings. Read back after a write before scheduling. Recheck selected task membership and affected document versions against the latest board. A newer phase, changed task, or moved head cannot inherit the previous proof. Reconcile a real merge before reporting success or attempting a new one.
- Credit only the saved phase and task set. A group spanning phases 1 and 3 can ship 1 while 3 stays open. Never mark a group wholly delivered while obligations remain. Resetting a group's delivery cannot demote phase 1 or transfer it to the next PR. If a new task is added to merged, undeployed phase 1, preserve its earlier history and show only new work as owing delivery. Use this projection consistently for cards, status, work in flight, PR text, review and cleanup.
- Identify an archive by repository and PR identity. Reuse a verified identical archive. If a live group already owns the preferred storage name, choose a deterministic unused name on the fresh plan and preserve the group. Refuse a stale snapshot or ambiguous history. Retry by identity.
- Reuse `crew continue` under the same controller once the prior merge is confirmed on remote main. Archive the prior PR, retain independent groups, and publish a fresh branch and board in the existing atomic operation. When all integrating work has shipped, do not create an empty branch. Remaining non-code verification or independent groups still have owners. Retain a pending continuation if an explicit pause prevents it.
- Treat the configured merge method as intent. Record the actual method only when observed. For a merge commit, prove containment in main. For squash, rebase or an unknown method, verify the exact merged PR head covers the old tip and the observed result is on main. A clean old lane covered by that proof can start from the new base without bringing back rewritten history. Preserve dirty, claimed, diverged or unverified trees. Never force-reset or delete another owner's work. A lost reply verifies the same operation before retry. If the previous branch survived, do not push to it. If it vanished, use the archived PR and current main.
- Older plans can continue via verified history. When an old merge lacks reliable membership, keep known historical PRs, derive only demonstrable coverage and surface ambiguity. Never label every completed phase as shipped from the newest lane state. Reconcile stale board observations before reusing a branch name.

## 4. Open and wait through the ordinary workflow

**Entry.** An explicit natural-language request to the current overseer selects this named crew. Extend the existing controller-bound babysitter launch for the default group with an internal interim option. The overseer can inspect eligibility before committing to launch. No new user command, global setting or permanent change to ship policy. The same validation must reach the shared PR opener, including draft-to-ready and retry paths. A normal final or independent delivery keeps its existing procedure.

**Serialization.** Establish the request under existing scoped controller and admission checks before the next refill. Recheck pending launches and local and remote claims. Let existing writers finish a verified handoff before sealing the candidate. While preparing, do not start successors. Before launch and at the last publication boundary, enforce the same shared hold for automatic picks, targeted and independent starts, claims and both integration pushes, including the save after documentation publication. Revalidate ownership, active delivery and branch tip under the existing writer lease. Use the existing conditional branch and board transaction for races where a branch lease alone would admit a stale writer. No global lock across CI.

Publish the hold with a direct conditional record write, never through the offline queue. It counts once the remote has it. Then settle the race by order: **the hold is written, then the claims are read. A claim is pushed, then the hold is read, before any work starts.** Whoever comes second sees the first. A claim that finds a hold is withdrawn. A hold that finds a claim stays and waits for that worker's handoff before sealing. A claim push stays one create-only ref with no record write. Without an answer from the remote, neither side goes ahead.

Read the hold once in ordinary claim taking, after the push succeeded, and only for a spec with an integration branch. A withdrawn claim undoes only its own ref, local claim and reservation. Every push to the integration branch asks the same rule: claim-triggered saves, direct pushes, queued saves, opening and draft promotion. Skip pushing an already published candidate. Refuse a different sitter HEAD before it can move the branch. A permitted fix must build on the recorded tip, publish conditionally and renew candidate, CI and review evidence.

| Event | Required action |
|---|---|
| No candidate, definite refusal before send, or cancellation before send | Explain the blocker. Release only this unused attempt. Preserve work, previous pauses and the user's instruction to stop new starts. Never loop on a failed candidate. |
| Eligible and current | Confirm the branch, base and full head, run required pre-PR gates for that candidate, and open one ready PR. Include only proved work in its title, body and review sections. |
| Already open or uncertain send | Reconcile the same branch, number, head, sitter and receipt. No duplicate launch, create, push or merge. Missing CI means observe the existing PR. |
| Checks running, failed or changes requested | Keep this spec's later work held. Route only necessary PR maintenance to the authorized sitter. Act once per review ID. A changed head or materially changed base requires renewed proof and checks. Never silently add another phase. |
| Green and held | Keep the hold after the sitter releases its claim. Permit ordinary crew wait with no jobs for this recorded PR. Observe the exact PR through the existing bounded remote wait, including an external approval, closure or merge. Avoid a busy loop on green. |
| Authorized merge | Verify the same tested PR, base and head, checks, unresolved reviews and applicable ship policy. Preserve hold-for-review unless the existing approval workflow authorizes a merge. Observe the actual result separately. |
| Closed without merge | No delivery credit or continuation. Preserve the original branch and work, surface closure, reconcile a reopen or explicit cancellation before resuming. Cancellation never closes a remote PR implicitly. |
| Unknown state, interrupted wait or controller transfer | Preserve the hold and check the original operation on the next ordinary observation. Do not send twice, auto-cancel after a timeout or treat a missing branch as a merge. |
| Verified merge | Record membership, recover the destination when needed and verify publication before lifting the delivery hold. Apply ordinary eligibility to remaining work and restore available concurrency. An explicit pause still wins. |

A code merge confers no permission for deployment, content publication, credential setup or cutover. Actual verification and deployment markers require their own evidence. A user request to open a PR never supplies missing authority for additional operations.

## Integration and compatibility

**Older versions are refused, not supported.** Phase 1 added a layout per spec (`record/layout.ts`, `supportsSpecLayout`). A spec that gets a hold is raised to a new layout number in the same write, so an older plugin refuses that spec alone. Test that refusal once for claim, tick and PR sync. If the layout can't be raised, no release is opened. Sessions are restarted after the update.

Use the [fixture and placement map](research/2026-12-20-craft-delivery.md). Under `skills/spec/tools/`, keep graph decisions in `ready/delivery.ts`, what a candidate contains in `crew/rules/release-contents.ts`, the hold in `crew/rules/delivery-hold.ts` and attribution in `plan/delivery-history.ts`. The two `rules/` files are plain functions: no Git, files, processes, clock, random ids or bound host. Callers gather the facts. Keep Git, GitHub, time and host calls in existing adapters. Reuse `commands/crew/continue.ts` and `plan/revision/save.ts`. No parallel scheduler, background service, copied delivery branch or extra review panel.

Test joined records, ordinary Claude and Codex entry, and current and historical PR readers. File specs keep their current PR behavior. Verify that ordinary work can recover after an update. No bulk backfill.

## 5. Fit with fast-spec-operations

That spec starts after B is released. [The decision](ledger/decision-fit-the-hub.md) lists the rules B follows for it.

| B delivers | It can later |
|---|---|
| Request, hold, contents and proof on the board | Mirror them as confirmed documents, with nothing to import |
| Rules as plain functions | Run them in its simulator |
| Claim, then read the hold | Keep that order when claims move to the hub |
| One function that observes a PR | Call it from the sync, for every waiting crew |
| One rule before a push to the integration branch | Ask it before its automatic pushes |

The [release checklist](pr-opening.md) defines acceptance. Use synthetic records and a disposable bare origin with simulated host and GitHub replies. A passing replay establishes local behavior only. After an authorized plugin release, its release owner records the installed version and verifies the normal workflow in a disposable project. Do not hold this implementation PR open for its own installed proof.
