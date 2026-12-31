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

In A, let the running controller use its existing bounded board wait with no jobs when an identified release follow-up is outstanding. Recheck before sleeping so a just-published result is seen. A published completion or deployment wakes ordinary scheduling. A timeout only triggers observation. Keep user pauses and ownership checks. B extends that wait to changes only GitHub shows: `observePrs` (section 3) reads the PR, the wait compares the answer with the last one, and recording it is a separate step.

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
| Unstarted, nothing pushed and no worker | Leave it open |
| Unfinished work, or a change nobody accounts for, in the candidate's diff | Block the whole candidate. Preserve work and identify the gap |
| Unfinished work only in its own lane | It can't ship by accident. Report it as left out and kept |
| Complete, but not merged back yet | Not on the branch, so not in the release. Bring it in first: see `finish` in section 4 |
| Fixes and merges of main pushed by the PR's sitter | Part of the release, of no phase |
| A worker or claim that can still push to the integration branch | Wait for its handoff before sealing |
| Prior delivery or independent group | Keep its history. Do not credit or describe it again |
| Later gated action with no work in the diff | Keep its approval and downstream waits open. Confirm the completed part has a real phase boundary before proceeding |

Inspect **all** phases and assignments before projecting the PR list. Never filter out unfinished phases before checking blockers. Do not require the whole spec to be done. Exclude unrelated approval questions only when their scope is established and cannot affect this release. If a phase mixes done and future tasks, apply the safe correction from phase 1 where genuinely separable. A partial implementation cannot become “unstarted” through a rename, split, dropped checkbox or a missing workspace.

**What came in.** The integration branch changes in two ordinary ways: a lane's `merge-back <spec> --push`, and `spec.ts push` by the PR's sitter (fixes, merges of main, retriggers: `skills/spec/babysit.md`). Both save one entry after their push, the second push after publishing docs included (`publish/merge-back.ts:56,76`).

```ts
// SpecDoc.specBranch.pushes: one chain from cutFrom to the tip. It lives exactly as long as the branch.
interface BranchPush { from: string; to: string; by: LanePusher | "sitter" }
interface LanePusher { lane: string; phase?: string; unfinished?: true; beside?: string[] }   // as the board knew it then
```

A lane's entry names the lane, and the phase from that folder's claim when there is one. Tasks are not repeated: they carry their own commits. The chain belongs to the branch, so it survives a closed PR and ends when the branch ends. After a merge the phases carry the proof (`merges`). Closing a worker (`crew/settle-launch.ts`) has no part in this, so it can never wait for evidence.

Save it as a registered plan intent through `sendRecordIntent`, the way a tick does (`plan/record-tick.ts`), but queue it before the push and send it after (built in phase 2). After a crash or a lost push reply the retry finds nothing left to push, and the old tip is gone. The chain is read back from the tip, so an entry whose push never landed is never used. A lost reply is then replayed by the next command (`record/outbox.ts`), and the hub turns it into an `unsent` row. The key is the two tips, so a repeat changes nothing. A gap in the chain stays visible and means an older version or a raw `git push`. Give it to a lane only when it is that lane's commits and every phase of the lane is done. Otherwise answer **reconcile** and name the lane. The check reads published documents only, so a queued entry counts once it is sent.

Git alone was considered: first-parent history names the lane and tasks name their commits. It can't tell whose an unticked commit is when a lane holds several phases, which is the case this check exists for. One push for branch and record together was considered too: every handoff would then compete with every board write.

**The rule.** `releaseContents(facts)` in `crew/rules/release-contents.ts` is a plain function.

```ts
interface ReleaseFacts {
  phases: (DeliveredPhase & { done: boolean; shipped: boolean; onBranch: "all" | "some" | "none" | { unknown: string }; question?: string })[];
  changes: { commit: string; paths: string[]; owner: { phase: string } | "sitter" | { unclear: string; lane?: string } }[];
  unexplained: string[];   // differing paths without a commit
  dropped: { merge: string; paths: string[] }[];   // left as on main by a merge. Told in the PR, holds nothing up
  writers: { phase: string; session: string }[];   // can still push to the branch
  known?: { number: number; state: string };       // 4a adds the uncertain attempt
}
type ReleaseContents =
  | { kind: "eligible"; phases: DeliveredPhase[]; leftOut: string[] }
  | { kind: "blocked"; by: { phase: string; reason: string }[] }
  | { kind: "nothing-new" }
  | { kind: "reconcile"; reason: string; lane?: string };
```

`crew/rules/branch-changes.ts` says whose each change is, also as a plain function. Names of fields may change while building, the four answers don't. `crew/read-release-contents.ts` answers every Git question first and is used by the overseer and the opener alike, like the pair `landed-work.ts` and `read-landed-work.ts`. `pr/` doesn't import `crew/`, so `commands/pr/open.ts` passes the result into `openPr`. An `unknown` gives **reconcile**, never a phase that is silently left out. `deliveryOf` does leave it out (`plan/delivery-history.ts:28-34`), so it stays for final and independent PRs. For an interim release the opener stores this result as the PR's `delivery`, so the PR text and the record can't differ.

For an explicit release, pin the repository, default branch and tip, integration branch and tip, merge base, affected plan versions and relevant record identities. Compare the complete proposed diff with the saved pushes since the branch was cut. Account for merge-only resolutions, renames, deletes, modes, docs already on main, docs still unique to the branch, work after the last tick and unrelated commits. Use Git objects and NUL-safe path reads. A list of files or commit messages alone cannot prove content. Establish both directions, every included change is present and every effective candidate change is accounted for.

For older or pruned runs, recover evidence from the published board history, checked commits, lane and integration ancestry, earlier PR heads, handoffs and actual diffs. Avoid a blanket migration or dependence on an old folder. If history cannot resolve a change, name the paths and responsible work for reconciliation. Keep unrelated work and dirty checkouts intact. Re-evaluate after correction. Do not cherry-pick a subset for release.

## 3. Credit work once and recover the next destination

### Durable facts

Keep the board as the shared source of truth. Extend the typed readers, writers and validators together. Use optional data on existing documents. Avoid inventing a second PR state machine.

| Location | New information | Lifetime |
|---|---|---|
| Spec document, `specBranch.pushes` | Who brought which range onto the integration branch | As long as that branch |
| Phase document, `merges` (exists since phase 1) | PR number, head, merge commit and covered tasks | The only proof that a phase shipped. Written for every phase a release carried, also when no other phase waits for it (`owedMerges` looks only at waited ones today) |
| Spec document, optional `release` | Below | From the request until the next destination is ready |
| Default PR document, `delivery` (exists since phase 1) | What PR #n carried, copied from `release` once the number is known | Archived with that PR |
| Archived integration PR | Exact membership, reviewed head, number, merge commit, method when known and time | Never treated as a current lane |

```ts
// SpecDoc.release. Its presence is the release hold. There is no second flag.
interface ReleaseRequest {
  id: string;
  askedBy: string;
  askedAt: string;
  finish: string[];    // phases that may still be worked on before sealing
  sealed?: { branch: string; base: string; head: string; planVersion: number; shipAlone: string[]; phases: DeliveredPhase[] };
  pr?: number;         // sealed without a number: look it up before creating
}
```

It is not on the default PR document, because existing code drops it there: a first sighting of a new number rebuilds that document without `delivery` (`plan/pr-sync.ts:52`), and continuation replaces it and copies the old one into the archive (`plan/ops/spec-branch.ts:31`, `plan/ops/continue-branch.ts:32`). `delivery` also needs a PR number, which doesn't exist before opening.

**What removes `release`:** the write that publishes the next branch (put it in `specBranchPlan`, which `crew continue` uses), a conditional write once the merge is proven and nothing is left to continue, or a cancellation. Recording the merge does not: that write ends spec-branch mode (`plan/pr-sync.ts:140-149`), and the hold has to outlive it. It is never a registered intent, because those can be queued. `plan/release-request.ts` reads it fresh from the remote and writes it.

**Reading GitHub.** `pr/observe.ts` has `observePrs(runner: AsyncRunner, cwd, numbers)`. It makes one time-limited request for all numbers and returns per number a `PrReading`, `missing`, or `unknown` with a reason. Not being in a list is `unknown`, not `missing`. A `PrReading` holds repository, number, branch, base, head, state, draft, merge commit, merged and closed time, review decision, review ids and labels. It converts to `PrObserved` without a second call.

Build it on `toPrRows` (`pr/checks/rollup.ts`), which the board's list already uses. The held-PR wait compares a row from that list with a new reading, so two mappings would wake it every time. `pr view` takes one number, so use one `gh api graphql` request, or show that another single call works. It writes nothing and reaches no `commands/`, host adapter or board writer. `HOLD_LABEL` sits in a file that writes, so move it. CI stays with `pr wait`. Phase 3 builds this, and `crew/wait-pr.ts` gives up its own `gh pr view` at once. Recording stays in `plan/pr-sync-send.ts`. A review is not stored on the board.

The review ids of a reading only wake the wait. Whether to act on a review is decided by `reviewFor` (`commands/crew/targeted-launch.ts:45-60`), which uses GitHub's numeric id and a saved marker. The two ids are not the same.

Use existing PR fields where they already carry identity. Never store credentials, customer evidence, raw transcripts or machine-specific paths in shared release facts. Preserve unrelated extensions when updating documents. Clear only the previous attempt's fields on a new delivery. Reject invalid or contradictory active data for this spec without preventing unrelated reads.

### Identity and transitions

- Resolve the assigned PR using repository, number, expected base, current layout and exact head. Support both `feat/<spec>` and `crew/<spec>-<suffix>`. A number or shared commit alone cannot choose among different PRs. A confirmed rename of the same PR must still be supported. A linked lane, independent PR or archived PR cannot take over the current release.
- Send the same observed-merge transition through numbered commands and external board sightings. Read back after a write before scheduling. Recheck selected task membership and affected document versions against the latest board. A newer phase, changed task, or moved head cannot inherit the previous proof. Reconcile a real merge before reporting success or attempting a new one.
- Credit only the saved phase and task set. A group spanning phases 1 and 3 can ship 1 while 3 stays open. Never mark a group wholly delivered while obligations remain. Resetting a group's delivery cannot demote phase 1 or transfer it to the next PR. If a new task is added to merged, undeployed phase 1, preserve its earlier history and show only new work as owing delivery. Use this projection consistently for cards, status, work in flight, PR text, review, cleanup and “did it land?”. `crew/read-landed-work.ts:98-102` asks today whether the default PR document is merged. After a continuation that document is new, and after a squash the old commits are not in the new branch, so a shipped phase would read as never merged back and hold its dependents. Add to that check, don't replace it: a phase whose tasks are all covered by `merges` has landed. When only some are covered, ask the branch about the others alone, and leave out history up to the merged head. A PR merged before this version has no saved proof and keeps today's answer. Two callers depend on it: `crew/settle-launch.ts:78` and `crew/held-work.ts:68`.
- Identify an archive by repository and PR identity. Reuse a verified identical archive. If a live group already owns the preferred storage name, choose a deterministic unused name on the fresh plan and preserve the group. Refuse a stale snapshot or ambiguous history. Retry by identity.
- Reuse `crew continue` once the prior merge is confirmed on remote main. Archive the prior PR, retain independent groups, and publish a fresh branch and board in the existing atomic operation. When all integrating work has shipped, do not create an empty branch. Remaining non-code verification or independent groups still have owners. Retain a pending continuation if an explicit pause prevents it.
- **A lane left out of the release never stops the continuation.** It used to: an unclaimed lane with commits main doesn't hold was refused, and the hold would then have kept away the worker who could finish it. Cutting a new branch doesn't touch a lane. So keep the lane, its folder and any unsaved edits as they are, name them, and go on. Its next worker takes the new branch in with `merge-back`. A lane that can't be read is named too, since nothing touches it. Claims and assignments don't stop it either, whichever group they belong to (built in phase 3a).
- A PR that was closed and given up gets archived like a merged one, and the default document starts again as not opened. The opener refuses a branch with a closed PR (`pr/actions/open.ts:57-61`) and so does `commands/crew/delivery.ts:61-63`: both accept it once that number is archived. A later sighting of an archived number changes nothing, although its branch still matches.
- Treat the configured merge method as intent. Record the actual method only when observed. For a merge commit, prove containment in main. For squash, rebase or an unknown method, verify the exact merged PR head covers the old tip and the observed result is on main. The new branch then starts at a **join commit**: main's exact content, with main and the shipped head as parents (`crew/join-release.ts`). `cutFrom` is that commit. Every old lane, whole or half built, then merges against the right base, without old conflicts and without bringing back code the release removed. No lane is reset or force-pushed. The shipped commits show in the next PR's commit list, never in its diff. Preserve dirty, claimed, diverged or unverified trees. Never force-reset or delete another owner's work. A lost reply verifies the same operation before retry. If the previous branch survived, do not push to it. If it vanished, use the archived PR and current main.
- Older plans can continue via verified history. When an old merge lacks reliable membership, keep known historical PRs, derive only demonstrable coverage and surface ambiguity. Never label every completed phase as shipped from the newest lane state. Reconcile stale board observations before reusing a branch name.

## 4. Open and wait through the ordinary workflow

**Entry.** An explicit natural-language request to the current overseer selects this named crew. Extend the existing controller-bound babysitter launch for the default group with an internal interim option. The overseer can inspect eligibility before committing to launch. No new user command, global setting or permanent change to ship policy. The same validation must reach the shared PR opener, including draft-to-ready and retry paths. A normal final or independent delivery keeps its existing procedure.

**From request to seal**

1. Write `release` with a direct conditional record write, never through the offline queue. It counts once the remote has it.
2. Read the claims. Workers already running go on to their normal handoff. A phase that is complete by then is included. The overseer says at the start whom it waits for.
3. Ask `releaseContents`. Put in `finish` what the branch still needs: a partial phase that is already on it, or a complete one that was never merged back. Name it and let only that go on. The request stays and opens by itself afterwards. If that phase waits for a person, it shows in *Needs you*.
4. With no claim of an integrating phase left, write `sealed` and raise the spec's layout in the same write. Not earlier: a running worker of an older version could no longer tick. Then read the claims once more. If one appeared, drop the seal and go back to step 2.
5. Launch the sitter. It runs the pre-PR gates, fixes what they find, and opens the PR, as a babysitter does today. Read the remote branch right before creating, and write the PR's number after.

**The overseer's command** is `crew release --spec <spec> --controller <current>` (built in phase 4a, in place of an option on the babysitter launch: a request exists before there is anything to launch). `--stop` drops the request or carries on without a closed PR. `--attribute <commits> --by <phase | pr>` settles commits nobody recorded, in `specBranch.attributed`. Every normal tick calls the same driver (`commands/crew/advance-release.ts`), and `releaseStep` decides each step.

**The sealed head is the authority** from step 4 on. Every observation compares it with the branch and the PR. It never moves. A tip still counts as sealed when the sitter's saved `pushes` lead to it from `sealed.head`, or when the overseer attributed it to the PR (`leadsTo` in `crew/rules/release-step.ts`). CI and review start over after such a push: a review, also an approval, counts for the commit it was given on (`reviewAt` in `crew/review-launches.ts`). `pr merge` asks the same question before it merges, also with `--now` (`crew/merge-sealed-release.ts`). A push whose entry isn't on the board yet makes the tick wait. Any other head means somebody got past the check, for example a push that passed just before the seal, or an older version. Without a PR, drop `sealed`, keep the request and go back to step 2. With a PR, name the foreign commits and stop for the overseer.

**Was a PR created?** After a lost reply, look up the repository and branch once the time limit of the create has passed. A successful answer without a PR means none was sent. Then creating again and cancelling are both allowed. A failed lookup decides nothing.

**The rule.** `crew/rules/release-hold.ts` holds two plain functions. They get facts and return yes or a reason.

```ts
mayStart(release: ReleaseRequest | undefined | "unread",
  { phase, integrating, claim: "new" | "own" | "take-over", who: "sitter" | "other" })
mayPush(release: ReleaseRequest | undefined | "unread", { branch, who: "sitter" | "other" })
```

`mayPush` compares with `sealed.branch`. The layout can't say it: after the first release the branch is `crew/<spec>-<sha>` instead of `feat/<spec>`, and once the merge is recorded there is none. Before the seal every handoff may push.

`commands/` reads the facts and hands the answer down as a check, the way `PushOptions.beforePush` works today. `pr/`, `claims/` and `publish/` don't import `crew/`. The caller decides who the sitter is from its claim on the PR group, because a relaunched sitter has a new session id.

**Starting work.** The release is written, then the claims are read. A claim is pushed, then the release is read from the remote. Whoever comes second sees the first. This is asked for every spec on the board, not only while it has an integration branch: between the merge and the continuation it has none. A claim push stays one create-only ref with no record write.

| Claim | No release | Asked, not sealed | Sealed |
|---|---|---|---|
| New | Goes on | Withdrawn, unless the phase is in `finish` | Withdrawn |
| Already this session's | Goes on | Goes on to its handoff | Withdrawn. No claim was left at the seal, so this one came late |
| Take-over of another's | Goes on | Goes on to its handoff | Withdrawn |
| The PR group's sitter | Goes on | Goes on | Goes on |
| A phase that ships alone (not `integrating`) | Goes on | Goes on | Goes on |
| The release can't be read, or origin didn't confirm the claim | Refused for a spec whose last known plan has an integration branch or a release. Today an offline claim goes on locally (`commands/claim.ts:107`) | Same | Same |

When nobody can tell, only a new claim is withdrawn. A take-over or this session's own claim is refused and stays, since its work may be under way.

To withdraw, `commands/claim-hold.ts` uses `mirrorRelease`, as `claim release` does, and then frees the reservation. If origin doesn't answer, both stay and the reply names `claim release`. A retried claim counts as this session's own: before the seal it goes on, and the release waits for it. The crew's receipts are written only after the hold was asked. After the merge `sealed.shipAlone` says which groups ship alone, because the spec no longer does. Task phases aren't held. A claim whose session ended is settled as today. One on another machine is named to the overseer, who can't end it. Automatic picks and targeted launches ask in `selectWork` (`commands/crew/tick-selection.ts`), before a folder is cut. `launchCheck` runs it again before dispatch. `launch` asks before it reserves.

**Pushing.** Lanes stay free. Only pushes to the integration branch ask `mayPush`. Before the seal handoffs may push, after it only the sitter.

| Push | Where |
|---|---|
| Handoff, and again after the docs | `publish/merge-back.ts:56,76` (through `leasePush`, so a check in `pushBranch` alone misses it) |
| Task tick | `plan/record-tick.ts:55` |
| Save when a claim is taken | `commands/claim-push.ts:16` and its first publication |
| `push`, `publish-docs`, and what they send later | `commands/push.ts`, `publish/save-send.ts:71` |
| Opening and draft promotion | `pr/actions/open.ts:133` |
| A tick made offline and sent later | `plan/intents.ts:66-75` through `publish/push-commit.ts:11` |
| `resolve-docs`, when it brings the branch up to date | `publish/resolve-docs-sides.ts` through `save-send.ts` |
| `plan revise --apply` with files | `plan/revision/publication.ts` |
| `crew start`, which cuts a missing branch again | `commands/crew/spec-branch.ts`: refused while a release exists |

Make the check a required option of `pushBranch` and `pushCommit`, so a forgotten caller doesn't compile. Give the two integration pushes in `merge-back.ts` a function of their own that requires it. `leasePush` itself stays free of it, because claims and new branches use it as well. `plan/push-gate.ts` builds the one check every push gets, `(branch) => hold | undefined`. It asks origin only for a name that can be a shared branch. A branch that shipped and was followed by another stays closed also without a release.

A queued tick that has to wait keeps its place in the queue, lets the entries after it through, and `record status` tells its session why. It is stored as refused plus `waits`, so an older version never pushes it. It doesn't stop `crew continue`. If its commit is already on the branch or on the next one, it is recorded without a push. Otherwise it is refused once the next branch exists.

**When the overseer is gone.** The request is on the board, the crew's run only in one clone. So the request belongs to the spec, not to a run: whoever runs a crew on that spec carries on with it. `crew start` on another machine doesn't cut a branch while `release` exists. It adopts the request, and `crew continue` publishes the next branch. A run can't finish while `release` exists, and pausing or standing down keeps the hold. The refusal names who asked, when, and the PR. The new overseer can cancel when no PR exists and none was sent, or once the PR is observed closed. A move to the other app works once no worker or sitter runs, so with a held PR it does.

| Event | Required action |
|---|---|
| Nothing new to ship, or cancelled before a PR could exist | Say so and remove `release`. Preserve work and previous pauses. |
| Blocked by unfinished work on the branch | Keep the request. Only the named phase goes on. Check again when its evidence changes, never in a loop. |
| Eligible and current | Confirm the branch, base and full head, run required pre-PR gates for that candidate, and open one ready PR. Include only proved work in its title, body and review sections. |
| Already open or uncertain send | Reconcile the same branch, number, head, sitter and receipt. No duplicate launch, create, push or merge. Missing CI means observe the existing PR. |
| Checks running, failed or changes requested | Keep this spec's later work held. Route only necessary PR maintenance to the authorized sitter. Act once per review ID. A changed head or materially changed base requires renewed proof and checks. Never silently add another phase. |
| Green and held | Keep the hold after the sitter releases its claim. Permit ordinary crew wait with no jobs for this recorded PR. Observe the exact PR through the existing bounded remote wait, including an external approval, closure or merge. Avoid a busy loop on green. |
| Authorized merge | Verify the same tested PR, base and head, checks, unresolved reviews and applicable ship policy. Preserve hold-for-review unless the existing approval workflow authorizes a merge. Observe the actual result separately. |
| Closed without merge | No delivery credit or continuation. Preserve the original branch and work. Say that work is stopped and ask once in *Needs you*: reopen it, or carry on without it. Carrying on archives the PR (section 3), removes `release` and keeps the branch and its fixes. The next release opens a new PR. If GitHub can't reopen it, open a new one the same way. Cancellation never closes a remote PR implicitly. |
| Unknown state, interrupted wait or controller transfer | Preserve the hold and check the original operation on the next ordinary observation. Do not send twice, auto-cancel after a timeout or treat a missing branch as a merge. |
| Merged at another head than the sealed one, such as “Update branch” on github.com | If that head contains the sealed one, credit the sealed phases, name the extra commits and continue. If not, name what is missing and ask. The overseer goes on with `crew continue`, which counts nothing as shipped. The work stays in its lanes for the next release. |
| Verified merge | Record membership, recover the destination when needed and verify publication before starting work. The hold ends in the write that publishes the next branch. Apply ordinary eligibility to remaining work and restore available concurrency. An explicit pause still wins. |

A code merge confers no permission for deployment, content publication, credential setup or cutover. Actual verification and deployment markers require their own evidence. A user request to open a PR never supplies missing authority for additional operations.

## Integration and compatibility

**Older versions are refused, not supported.** Phase 1 added a layout per spec (`record/layout.ts`, `supportsSpecLayout`). The first seal raises that spec to `RELEASE_LAYOUT = 6` through `guardedSpec` and `guardProblem` (`plan/docs/release-checks.ts`), which also stop a raise that would skip an unfinished upgrade, so an older plugin refuses its ticks, plan changes and PR sync. Two things still pass: a claim from a clone that hasn't fetched the board (`claims/world.ts` reads its local copy), and `merge-back`, which never checks the layout. The claim shows up when the claims are read. The push shows up as a head that differs from the sealed one. Test both. If the layout can't be raised, no release is opened. Codex has to run this version too before the first release, or its sessions are shut out of that spec.

Use the [fixture and placement map](research/2026-12-20-craft-delivery.md). Under `skills/spec/tools/`, keep graph decisions in `ready/delivery.ts`, what a candidate contains in `crew/rules/release-contents.ts`, the hold in `crew/rules/release-hold.ts` and attribution in `plan/delivery-history.ts`. The two `rules/` files are plain functions: no Git, files, processes, clock, random ids or bound host. Callers gather the facts. `tests/runtime-boundaries.test.ts` checks that for the whole folder, transitively, and scans for the clock, random ids and `node:` imports, which `importScanner.reaches` can't see. `phaseMerged` and `prGroupOf` reach Git today, so callers pass their answers in. Where the placement map names other files (`crew/phase-evidence.ts`, `crew/delivery-hold.ts`), this section wins. Keep Git, GitHub, time and host calls in existing adapters. Reuse `commands/crew/continue.ts` and `plan/revision/save.ts`. No parallel scheduler, background service, copied delivery branch or extra review panel.

Test joined records, ordinary Claude and Codex entry, and current and historical PR readers. File specs keep their current PR behavior. Verify that ordinary work can recover after an update. No bulk backfill.

## 5. Fit with fast-spec-operations

That spec starts after B is released. [The decision](ledger/decision-fit-the-hub.md) lists the rules B follows for it.

| B delivers | It can later |
|---|---|
| Request, hold, contents and proof on the board: `release` and `specBranch.pushes` on the spec, `merges` on the phase | Mirror them as confirmed documents, with nothing to import |
| `releaseContents`, `mayStart` and `mayPush` as plain functions | Run them in its simulator |
| Claim, then read the release, for every spec on the board | Keep that order when claims move to the hub |
| `observePrs(runner, cwd, numbers)` in `pr/observe.ts` | Call it once per project from the sync and store the answer in its own table |
| `mayPush(release, { branch, who })` before a push to `sealed.branch`, lanes free | Ask it before its automatic pushes |
| Evidence saved with each push as a normal queued change, none by closing a worker | Turn it into `unsent` rows, and delete the launch files without losing any |

The [release checklist](pr-opening.md) defines acceptance. Use synthetic records and a disposable bare origin with simulated host and GitHub replies. A passing replay establishes local behavior only. After an authorized plugin release, its release owner records the installed version and verifies the normal workflow in a disposable project. Do not hold this implementation PR open for its own installed proof.
