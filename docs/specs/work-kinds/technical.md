# Work Kinds — Technical

Paths under `skills/spec/tools/`. Ground truth: `research/2026-12-25-wave-1-*`, `wave-2-*`, `craft-*`.

## The kind of a phase

`core/work-kind.ts`, shaped like `core/gate.ts`:

```ts
export const WORK_KINDS = ["design", "code", "setup", "check", "ask"] as const;
export type WorkKind = (typeof WORK_KINDS)[number];
export function isWorkKind(value: unknown): value is WorkKind;
export const isCode = (kind: WorkKind): boolean => kind === "code";
```

| Where | Field |
|---|---|
| Phase file frontmatter | `work: setup` |
| Record phase document | `work?: WorkKind`, and `code: boolean` always written as `work === "code"` |
| `PhaseState` | `work?: WorkKind`; absent with `code: false` = "no code", kind not said |

- **Reading is lenient:** an unknown `work` is ignored and `code` decides. Don't read it with `oneOf(…, problems)` as `gate` is: one problem makes the whole phase unreadable and `readJoinedPlan` drops it silently.
- **Writing is strict:** `plan apply`, `phase add` and `plan revise`'s `addPhase` refuse a phase without `work`. The old `--code false` answers with the new wording.
- `phase set --work <kind>` and `setPhase` change it. To `code` or from `code` is refused once the phase has merges or tasks ticked by a commit.
- Do not reinterpret completed evidence across the code boundary. Check the current obligation again in `plan/ops/tick.ts` for both directions, including moves and delayed ticks. Ordinary code requires its pushed commit. Keep the explicit gate path. A design label alone never records approval. Preserve the phase and task binding of answered and pending questions, or refuse the unsafe move without writes.
- No board-wide layout bump. Older versions ignore `work` and keep it on their patch updates. A phase they create has none and shows as before. For an open task moving from evidence to commit proof, including conversion in place, extend `guardedSpec` at the change and revision boundaries. Raise only that spec’s minimum writer layout in the same write. Plain labels stay additive. Preserve older rejected work in the existing recovery path and let the current writer report the changed obligation.
- The field passes through `plan/state-source.ts`, `plan/join.ts`, `plan/record-plan.ts`, `phases/split.ts`, `plan/ops/split.ts`, `phases/set.ts`, `plan/ops/set.ts`, `plan/ops/add.ts`, `plan/revision/history.ts`, `plan/plan-intents.ts`, `phases/template.ts`, `plan/export.ts`. Both splits carry `gate` along with `work` and `why`.
- Use `addWork`, `setWork`, `splitWork`, `moveWork` and `tickWork` for new phase additions, edits, splits, moves and ticks. Resolve open positions to task IDs before queuing a split. An older sender leaves these commands queued. A current sender can pick them up even at the same board tip.
- A uses per-spec writer layout 7 for newly required commit proof. B must allocate a distinct next writer layout when integrating. Leave board metadata unchanged. See [old sender replay](research/phase-1/2026-12-26-old-sender.md) for the rollout constraint. The old sender discards evidence for refused legacy ticks on its own machine. The release owner ships phase 8 first. Before converting work, older offline senders with outstanding edits must update or drain their queues.

**Join.** Check each working copy against the primary kind and approval obligation before matching task text or taking a deployment mark. Leave incompatible proof in its original tree and explain it in the join result. Retain valid legacy file and joined evidence. A full join or automatic migration with unmatched work leaves the spec in files. Importing from a tree into an existing board leaves incompatible proof in that tree.

**Approvals.** Keep a pending design gate before the code. Extend `plan/revision/approvals.ts` for that case so the original code waits for the design and keeps its implementation tasks. Move the open task and bound question together, retain consumers and prevent cycles. Keep the current downstream rule for post-release approvals. Preserve answered history and refuse ambiguous moves.

## The reason for a wait

`why`: a map from a `needs` / `needs-merged` / `needs-deployed` reference to one line. Frontmatter `why: { "9": "header row of the export" }`, record `why?: Record<string, string>`, command `--why "9=header row of the export"`. Required only when a code or design phase waits for a `setup`, `check` or `ask` phase, in a new or changed edge. Existing edges stay valid; the doctor warns. `goal-paths` can use the same field for every edge.

In A, resolve local, named cross-spec and range targets using the same reference rules as readiness. Check the final proposed graph, including changes to the target kind. Use `needs` for work that never ships. Direct new release waits to code. Split mixed targets by obligation. Diagnose old mismatches with the specific edge to repair and retain their current semantics pending correction. Never manufacture release credit. For missing external facts report an unresolved wait.

Keep reasons aligned with the normalized reference through `plan/revision/transfer.ts`. Carry a reason only for an unambiguous equivalent redirect. Revalidate changed and expanded targets and require a fresh explanation on conflict. When the last edge to a ref goes away, emit a nested null for its reason in `phaseOps`. Verify by rereading after deleting one of two waits, redirecting the other and adding the first back.

## The kind of a card

Reserved tags `Work: design`, `Work: code`, `Work: setup`. `cards/work-tag.ts` reads and writes them. `card add|update --work <kind>`; at most one per card. `check` and `ask` are refused with a pointer to idea.md's *What is a card*.
- A card without one shows the distinct kinds of its open covering phases as derived information. Leave it unset when there is no evidence. Never persist a guess or turn a residual ask into a new card.
- Match reserved names without case. Validate the final set on creation, ordinary tag changes, import and replay. Show conflicting or invalid legacy work tags on the card and repair them together with one explicit kind edit. Preserve other tags and closed-card protections.
- Reuse tag removal and addition against the latest card for an unversioned kind-only edit. A mixed or versioned edit needs one patch with the original version check. Use a distinct queued command when the old decoder cannot represent the edit. Never pass `work` into the generic field patch or persist it as a card property.
- `card list` and the page show the kind apart and never group by these tags. Compute the untagged bucket after filtering. The list row carries a `work` array when known or `workProblem` for invalid tags. The raw card keeps its tags. Phase 5 applies the same grouping rule to the page.
- Backlog files get no kind: `one-board` turns them into cards.

## Live

`deployed` stays the stored fact (a day), so older versions and `needs-deployed` understand it. New is who writes it.

### Phase 3, independent of the kind rollout

1. Start from a complete published plan in an open, eligible spec. Exclude retired phases, empty work, open or unpushed tasks and existing marks. For code collect **all** verified default-branch merges covering its tasks. Include an all-ticked producer in `owedMerges` even with only a deploy waiter and no saved delivery, retaining commit containment and timing checks. Use the matching merged PR document for older work only when delivery membership and coverage agree. `phaseShipped` alone can accept missing evidence. No proof means no write. A known merged phase stays merged until every contributing commit qualifies.
2. Read published settings and changed paths for each merge. With path rules, combine the first-parent diff with all PR files, including old names. The last commit of a rebase can miss earlier changes. A matching `deploy.paths` without a gate requires manual confirmation. A matching paths-and-gate pair keeps the babysitter’s existing deploy and evidence path. Neither may be bypassed by a green run or the timer. Missing or invalid required facts defer the decision. No deploy section is a valid default. A gate confirms its own verified merge. Keep the gate name on the matching PR and SHA in the phase’s shared merge history until the other merges qualify. A person may explicitly confirm the entire current phase. Recheck queued human evidence against the same coverage before writing the day.
3. Extend the GitHub adapter for this decision. Require successful, complete reads with valid rows, workflow identity, head SHA, start time, status and conclusion. The existing 50-row cap and permissive parsers cannot prove success or absence. Page through results or defer incomplete reads. Use a verified merge time for this SHA from the matching PR, never a task or author date. The stored PR day is too coarse. Use the exact merged timestamp from the matching observation or fetch it by PR number. Check process exit before parsing. Read changed paths with NUL delimiters when using Git.
4. Pure rule per commit in `plan/live-rules.ts`. Pending runs wait. Require success for every run. A failed or cancelled run can recover through a later success of the same workflow on the default branch with proven containment of the original merge. Unresolved failures retain the workflow name. Unknown results wait. Only a confirmed empty list at least ten minutes after the merge qualifies by time. Recheck failures and pending results.
5. Call `sync/settle-live.ts` from writable post-round settlement in `sync/keep-current.ts`, outside the sync lease. Return a reason for deferred evidence rather than losing it in the outer catch. Respect `writes: false`, source checkout protections and writer guards. Use the existing PR cadence, bounded asynchronous reads and a project lease for duplicate observers. Rotate through at most ten distinct commits per round so persistent failures cannot starve older work. Store settled evidence per project and SHA in the hub. Recheck project policy separately. Keep the latest reason available to readers without GitHub calls.
6. Follow `plan/record-seen-prs.ts` with a direct `guardedWrite` and `writeRecord`. Replan in `plan/ops/live.ts` against the current tip. Check complete membership, task coverage, pending local work, merge set, published policy revision and concurrent marks. Evaluate closure with the resulting marks. If anything changed or origin failed, defer and retry from evidence on the next writable round. Never expose an unconfirmed automatic result through the offline queue.
7. `statusDue`, `finish` and `isFinished` must keep joined code awaiting release eligible for another round. Preserve explicit terminal statuses, paused work, taxonomy and the existing start requirement. Use the recorded lifecycle status to select candidates, never the all-ticked shortcut. Route inferred closure from `commands/finish.ts` through the same fresh-plan decision. A generic status edit checks only the previous status. Defer if new work intervenes. For a spec entering automatic tracking, use the existing per-spec compatibility boundary before an older writer can close at merge or issue a blanket gate mark. Apply it with the protected transition, respecting active handoffs. Do not change unrelated specs. An old terminal status without provenance remains explicit. B keeps all unfinished non-code work open. No automatic file-only marks or changes to file-only release evidence.

**After-merge checks.** Require positive identification of a check. Gates already have a separate path. For legacy mixed work, reproduce the actual evidence first and separate the check through review if its type cannot be proven. Never infer a check from a missing SHA, a title or a late tick. Keep ordinary uncovered code blocking.

### Phases 4 and 5, after A and B

Phase 4 extends B’s closure rule. Share a pure `holdsSpecOpen` decision over phase facts in core. Design, code, setup and unsorted work hold while unfinished. An ask never holds, a check holds only for an open dependent. Carry kind, release and dependency facts into graph marks from both sources. An unreadable plan cannot prove completion. A named wait still requires its target even in a closed spec. Keep build completion, merge proof, deployment, crew delivery and session safety distinct.

When automatic closure leaves open asks or checks, the spec document records their ids in `followUps`. Only a matching named request can resume one under that status. A status change clears the list. Explicit terminal states retain their protection. On publication, recalculate check consumers from the current board and published file plans. Whole-spec coverage uses the same obligations. Named coverage still needs completion of exactly that work.

Phase 5 owns presentation. `plan/phase-stage.ts` derives `todo | doing | built | merged | live | done`. `cards/coverage.ts` keeps completion separate from the stage. `plan/work-left.ts` formats status, resume, list and focus. Board version 4 adds `lanes.noCode`, and page version 2 distinguishes merged, live and done squares. A card with no work evidence stays unclassified. A mixed card counts once under code if it includes code.

## Picking
- A must implement implicit predecessors before the first join that knows kinds. Skip setup, checks and asks as implicit blockers of building. Share predecessor selection across linear and partially declared plans, `phaseNeeds`, `needsOf`, join, ranking and release ordering. Preserve explicit edges and file conflicts.
- C prioritizes design and code, then work already begun within each group. `selectExecutePhase` with no hint takes design or code only. `/spec execute <spec> <phase>` runs any kind.
- Crews: unchanged for what they launch (code). A crew may finish once code is delivered, design, unsorted work and required checks are complete, and claim, approval, question, publication and PR checks pass. Name remaining work and releases. An outstanding setup keeps the spec open.
- Board: new lane `noCode` in `Board`; the ready lane holds design and code.

## Tests
Extend the files listed in the craft recon. New: a pure test of the live decision table; one that an unknown `work` leaves the phase readable; one that `work` survives an older writer's patch; and no-code phases in the crew simulator. No real Git test is needed.
