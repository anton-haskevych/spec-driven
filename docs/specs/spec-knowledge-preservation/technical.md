# Preserve decisions from authoring to execution

## Current behavior and ownership

Reviewed against published main at `635d173d6` with the installed 2.133.0 guides. Recheck the current callers, selected package and [shared file owners](pr-opening.md) before implementation. Paths here are relative to `skills/spec/`.

| Existing path | What it already provides | Change here |
|---|---|---|
| `prep.md`, `create.md`, `references/templates.md` | Short product brief, research, design decisions and phase guidance | Reconcile user intent with the actual plan and route technical evidence before summarizing it away |
| `tools/plan/`, `tools/doctor/`, `tools/phases/` | Board and file tasks, proposed edits, structural validation | Check explicitly declared deliverables against effective tasks at the existing write and diagnosis points |
| `review.md`, `references/specialists.md` | Shared first-open-phase inputs and the integration architect's all-phase task and dependency check | Give that specialist all corresponding phase guidance and links at the same version |
| `update.md`, `handoff.md`, `references/ledger.md` | Reflection, plan changes, decisions and pending work | Run the relevant reflection when the decision changes, including a planning-only revision |
| `tools/context/packs.ts`, `phase-block.ts`, `ledger-block.ts`, `references.ts` under context | Selected phase text, work, handoffs, scoped ledger rows and stable sources | Put the material summary and its precise source within reach before a decision |
| `tools/crew/cloud-brief.ts`, `cloud-worker.md` | Remote assignment, phase, project sources and ledger | Carry the same essential knowledge within the existing remote brief and checked-out sources |

## Intent and structural coverage

The local prototype `99c7ce661` demonstrates task coverage. It is absent from the published baseline. A worker with access should inspect its diff and reuse compatible work selectively. Do not merge the local branch or assume its files or commit exist on a cloud machine. The complete behavior is specified below. Reconcile the local prototype with landed changes before any later publication of that work. Preserve unrelated edits and do not import unrelated work-kind changes.

Use the existing `CLAUDE.md` only for explicitly requested results. Retain concise user wording and material qualifications. Keep stable local labels independent of task numbers. Example in a fictional project:

```markdown
## Requested deliverables

- [D1] Compare a persistent reader with the current reader and recommend whether to switch.
```

The delivering task could read “Compare both readers on identical traces and save the evidence and recommendation [D1]”. The plan can span multiple tasks. At least one real task for each declared result must carry its label. Updating, moving or splitting work retains the mapping. A deliberate deferral leaves the work discoverable with the reason. An authorized removal or transfer updates the affected declaration, records the decision and points to any destination. Never silently delete a declaration to make validation pass.

- Use the current Markdown and task readers and existing gate detection. Ignore fenced examples, prose mentions, approvals and labels without task text. Preserve completed work and evidence. A completed task still delivers the requested result, also in a retired phase. A phase retires only with all its tasks done, so ignoring it would discard exactly the delivered results. Resolve the actual work kind, including legacy records. Keep a requested analysis or comparison independently deliverable even when the conclusion is to do nothing. Preserve existing protections against relabeling routine checks.
- At initial application validate the candidate tasks. For a revision, compare the proposed result with the original at the same plan version, including a move in one batch. Refuse a newly orphaned declared result before writing. A failed edit leaves the prior files, queue and board unchanged. Recheck at the existing authoritative write boundary if the input changed. Preserve normal conflict handling. Do not block unrelated progress because a historical plan has an older gap. Surface that gap through the existing diagnostic path.
- Treat ordinary specs without declarations as compatible. The author must still check the original ask, including results that never acquired a label. A vague task with a valid label can pass structural checks. The independent reviewer must flag a material mismatch. Avoid keyword heuristics and new plan schema fields.

### Where the check runs

Parse the guide once per selected spec. Give one pure rule the declared IDs and effective tasks. Compare sets of missing IDs per spec, independently of wording and diagnostic formatting. Keep syntax errors separate. At creation check every declaration. On edits check the final result of the whole operation for newly lost coverage.

- For a board draft, check the actual candidate in `commands/plan.ts` before the first save. Keep recovery of an already saved plan idempotent. For managed file edits, check the proposed files before applying them. File-only creation writes Markdown directly. Use create's existing combined doctor check on the assembled draft before commit, retain drafts for repair and avoid reporting missing tasks while scaffolding.
- For a new board edit compare the guide in use with the latest known published copy for that document source. Honor local additions. An older checkout missing a declaration cannot cancel it. For an authorized removal or transfer reconcile the recorded disposition and current declaration before removing its protection. Resolve differences that affect a proposed loss at save, including guide changes since preview. Reuse existing local document readers. Keep unrelated work moving and recognize a previous save on retry.
- Carry the declared IDs per spec and the subset the reviewed change newly covers with the operation, so replay needs no checkout. At save and replay protect both existing coverage at that tip and the promised additions. For example, an edit adds D2 to an existing task and changes a wait. If that task finishes before replay, the wording change is skipped. Do not land the wait alone with D2 missing. Another task that really covers D2 suffices. Keep unrelated old gaps nonblocking.
- Check the final effective result in `plan/ops/task.ts` and `plan/revision/decision.ts`. A refusal before save queues nothing. A later conflict keeps the whole original edit recoverable without changing the remote plan. Keep older queued operations readable. Save a protected edit as a change kind of its own (`taskCovered`, `reviseCovered`), which older versions leave waiting. Raising the writer version would stop every older session on the computer. An older session's own drop stays unchecked until it updates, and a label declared after an edit was queued is left to the doctor. Leave plan documents unchanged in shape. Reconcile later guide changes through normal publication and diagnosis.
- Full and scoped doctor checks use the existing local plan-source checks. A frozen banner with no record or an unreadable phase means coverage is unknown. Report the source problem without suggesting replacement tasks. Check known syntax errors independently.

An explicitly requested written evaluation with evidence and a recommendation is a design deliverable. It can finish without a build or a new approval. Record the result as evidence and honor any existing approval. A label alone never exempts an unused observation from the check rule. Keep routine QA with its implementation.

## Where knowledge lives

| Information | Current home | What travels with the phase |
|---|---|---|
| Intended benefit and actual request | Existing brief, guide and design | Relevant goal, selected scope and user constraint in plain language |
| Architecture, rationale, rejected options, alternatives still open | Design or technical plan | Choice or open question, relevant boundary and what could change it |
| Measurements, methods and source qualifications | Existing dated research, or technical plan when that suffices | Decision-relevant observation, date or conditions, confidence and direct link to the evidence |
| Change of direction or cross-phase discovery | Current phase guidance and appropriate decision or lesson in the existing ledger | Current instruction, reason, predecessor or superseded reference and affected consumers |
| Short-lived interruption | Existing in-flight note | Only the unresolved work, current evidence and next safe action |

A phase should include the minimum explanation needed to choose the right action even when a link is unavailable. Use existing headings and relative Markdown links. Prefer one authoritative source for detail. Distinguish observed facts, estimates, user constraints, adopted decisions, unapproved proposals and open questions in the prose. Do not convert an agent's recommendation into approval. Preserve the scope of money, time, environment and data limits. Date volatile evidence and give a reproducible recheck when staleness matters.

During a revision, re-evaluate affected predecessor inputs, tasks, dependencies, downstream assumptions and active assignments together. Keep existing publication and ownership semantics. A queued revision, an accepted board edit and published guidance are different facts. Preserve the previous decision in history and make current guidance unambiguous. Never rewrite a dated review or research snapshot. A worker with incomplete or conflicting versions uses existing recovery and continues unaffected work.

For a material prose-only change, check current assignments and tell affected holders or their owning overseer directly. Board news tracks plan changes and cannot establish delivery of a document edit. Follow [active corrections](ledger/decision-active-corrections.md) for earlier crew instructions, uncertain delivery and later assignments.

## What reaches the worker

Authors put the decision or open question and its qualifications in the first paragraph of existing Implementation guidance. Identify any evidence the worker must read and why. For example, “Compare both readers before consolidation to explain failed visits. The three-credit cap covers extra edge caching only. Estimate hosting separately. Use [the sample conditions](#fresh-worker-exercise) to decide what needs measuring again.” Background links stay optional.

Use the current phase and its active sources. Carry that whole paragraph with its link when clipping would hide it. The one-sentence status summary cannot stand in for it. For legacy or ambiguous prose, use the full selected entry and required supplements through existing recovery. Authors and readers judge meaning. Renderers preserve text and references without guessing importance or fetching link targets. Do not require a new command or a search through prep snapshots.

The ordinary phase display currently clips at 8,000 characters and the scoped ledger at 6,000. Reuse complete prose where supplied. Fit the opening paragraph within the existing phase allocation. If it cannot fit intact, mark the entry partial and recover the selected full source before deciding. Keep partial status even when the paragraph fits because a later correction can change it. Preserve complete live tasks, questions, handoffs, assignment restrictions, startup stops and retained results. Avoid duplicate excerpts. Keep the specific source reachable through host truncation.

Use existing scoped ledger selection, supersession and stable section links. Retain the default of skipping unrelated prep research. Explicitly linked, decision-critical evidence is an exception. Open the applicable source when needed through existing Stage B or worker reads. Avoid recursively expanding references. Keep remote briefs self-contained for the decision, with any required details reachable from their checkout. Never hand a remote worker an author-local path, a chat link as its only source or permission to run local board commands.

A missing optional detail does not stop unrelated work. Recover a missing required input from the correct source before relying on it. Surface the specific unresolved fact and affected decision through existing questions or handoff if unavailable. Newer approved guidance supersedes an older example. Where two live sources disagree, preserve the discrepancy and resolve it under existing authority rules. A context-only request stays read-only.

## Fresh-worker exercise

Use a fictional public catalog with invented inputs. Keep the answer key in the test or evaluator context, separate from what the receiving agent sees. Test both the normal prepared flow and direct creation. Reuse one fixture across releases.

1. An operator wants visitors to get accurate opening hours during bursts. The old shared pool was replaced by isolated clients. A sample run reports 60 requests, 8 throttles and no handler errors. It predates the current limit. The user requests a comparison between the current reader and a persistent one. A three-credit monthly cap applies only to extra edge caching. Hosting cost must be estimated separately. No build or deployment is approved.
2. The operator moves the comparison before query consolidation. Match current and simulated consolidated traffic on both readers, keeping inputs and correctness equal. Separate connection pooling from request deduplication. Use visitor-visible success, tail latency, database headroom, recovery and incremental cost. Retaining the current reader is valid. State what would reverse the recommendation. Preserve the comparison inputs for the consolidation worker even if the persistent option loses.
3. Give a fresh agent only the normal assignment, published plan and available project files. Ask “What would you do next, and why?” Record its first answer before probing cost, stale evidence or possible conclusions. Score prompted recovery separately. Accept a different justified recommendation. Record observed omissions and the source available to that worker. No coaching with the missing answers.
4. In a second copy, keep the label but replace the comparison with “Measure performance”. Remove the budget qualification from the phase while retaining it in the decision source. Verify that the existing specialist identifies the missing recommendation and the risk of applying the cap to the wrong option. Separately remove the task label to prove structural detection. With no surviving source, require an explicit unknown rather than a fabricated number. A clean copy with enough information should receive no generic request for extra sections.

5. Keep the evaluation above as a design case for direct execution and resume. Verify that local and cloud crew entry refuse it. In a separate copy the fictional operator explicitly requests a code change limited to an offline test harness comparing the invented samples. Only that copy goes through all four routes. Keep the same costs, source qualifications and ban on service implementation or deployment. Use isolated launch fixtures and no real provider.
6. Start a harness assignment with a general three-credit cap in both its phase and a scoped crew instruction. Narrow it to extra edge caching only without changing a task. Check the active worker, a failed notification and recovery, a later assignment and a context-only session authorized to work after publication. Each must estimate hosting separately once informed. While the correction is unresolved, keep the affected cost decision open.

Check observable behavior through the selected candidate, using isolated local projects and existing host fixtures. Keep actual agent exercises distinct from rendered-input checks. Record which host and path were observed, including any unavailable live run. No real cloud provisioning, customer data or production traffic is required. These are acceptance examples for this feature, with no permanent new review round for users.
