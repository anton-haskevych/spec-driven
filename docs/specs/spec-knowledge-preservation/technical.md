# Preserve decisions from authoring to execution

## Current behavior and ownership

Checked against main at `25f7cac18` and the installed 2.119.1 guides. The plugin is changing in parallel. Recheck the current callers, selected package and [shared file owners](pr-opening.md) before implementation. Paths here are relative to `skills/spec/`.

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

- Use the current Markdown and task readers and existing gate detection. Ignore fenced examples, prose mentions, retired phases, approvals and labels without task text. Preserve completed work and evidence. An existing completed task can still deliver the requested result. Resolve the actual work kind, including legacy records. Keep a requested analysis or comparison independently deliverable even when the conclusion is to do nothing. Preserve existing protections against relabeling routine checks.
- At initial application validate the candidate tasks. For a revision, compare the proposed result with the original at the same plan version, including a move in one batch. Refuse a newly orphaned declared result before writing. A failed edit leaves the prior files, queue and board unchanged. Recheck at the existing authoritative write boundary if the input changed. Preserve normal conflict handling. Do not block unrelated progress because a historical plan has an older gap. Surface that gap through the existing diagnostic path.
- Treat ordinary specs without declarations as compatible. The author must still check the original ask, including results that never acquired a label. A vague task with a valid label can pass structural checks. The independent reviewer must flag a material mismatch. Avoid keyword heuristics and new plan schema fields.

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

## What reaches the worker

Use the current phase and its active sources. Prefer a short decision paragraph early in the phase, paired with a direct reference to the supporting section. Put the material facts in the normal response. Do not require the worker to issue a new command or guess which prep snapshot to search. Reference paths are data. Use the selected spec's existing readers and document source rules, with no arbitrary file loading or external retrieval.

The current ordinary phase display clips at 8,000 characters, the scoped ledger display at 6,000. Assigned workers can get full phase prose and a retained result. These are observed limits, not targets. Resolve the applicable decision from the unabridged selected source before display clipping. Preserve complete live tasks, questions, handoffs, assignment restrictions, startup stops and the existing recovery locations. If the material is already present, avoid printing it twice. Keep the specific source reachable even when the host truncates an otherwise healthy response.

Use existing scoped ledger selection, supersession and stable section links. Retain the default of skipping unrelated prep research. Explicitly linked, decision-critical evidence is an exception. Open the applicable source when needed through existing Stage B or worker reads. Avoid recursively expanding references. Keep remote briefs self-contained for the decision, with any required details reachable from their checkout. Never hand a remote worker an author-local path, a chat link as its only source or permission to run local board commands.

A missing optional detail does not stop unrelated work. Recover a missing required input from the correct source before relying on it. Surface the specific unresolved fact and affected decision through existing questions or handoff if unavailable. Newer approved guidance supersedes an older example. Where two live sources disagree, preserve the discrepancy and resolve it under existing authority rules. A context-only request stays read-only.

## Fresh-worker exercise

Use a fictional public catalog with invented inputs. Keep the answer key in the test or evaluator context, separate from what the receiving agent sees. Test both the normal prepared flow and direct creation. Reuse one fixture across releases.

1. An operator wants visitors to get accurate opening hours during bursts. The old shared pool was replaced by isolated clients. A sample run reports 60 requests, 8 throttles and no handler errors. It predates the current limit. The user requests a comparison between the current reader and a persistent one. A three-credit monthly cap applies only to extra edge caching. Hosting cost must be estimated separately. No build or deployment is approved.
2. The operator moves the comparison before query consolidation. Match current and simulated consolidated traffic on both readers, keeping inputs and correctness equal. Separate connection pooling from request deduplication. Use visitor-visible success, tail latency, database headroom, recovery and incremental cost. Retaining the current reader is valid. State what would reverse the recommendation. Preserve the comparison inputs for the consolidation worker even if the persistent option loses.
3. Give a fresh agent only the normal assignment, published plan and available project files. Ask what it would do, why, which cost limit applies, what evidence is stale and which conclusion it can draw. Check against the independent facts above. Accept a different justified recommendation. Record observed omissions and the source available to that worker. No coaching with the missing answers.
4. In a second copy, keep the label but replace the comparison with “Measure performance”. Remove the budget qualification from the phase while retaining it in the decision source. Verify that the existing specialist identifies the missing recommendation and the risk of applying the cap to the wrong option. Separately remove the task label to prove structural detection. With no surviving source, require an explicit unknown rather than a fabricated number. A clean copy with enough information should receive no generic request for extra sections.

Check observable behavior through the selected candidate, using isolated local projects and existing host fixtures. Keep actual agent exercises distinct from rendered-input checks. Record which host and path were observed, including any unavailable live run. No real cloud provisioning, customer data or production traffic is required. These are acceptance examples for this feature, with no permanent new review round for users.
