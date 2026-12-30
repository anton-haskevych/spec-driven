# Preserve decisions from authoring to execution

## Current behavior and ownership

Reviewed against published main at `635d173d6` with the installed 2.133.0 guides. Recheck the current callers, selected package and [shared file owners](pr-opening.md) before implementation. Paths here are relative to `skills/spec/`.

| Existing path | What it already provides | Change here |
|---|---|---|
| `prep.md`, `create.md`, `references/templates.md` | Short product brief, research, design decisions and phase guidance | Reconcile user intent with the actual plan and route technical evidence before summarizing it away |
| `review.md`, `references/specialists.md` | Shared first-open-phase inputs and the integration architect's all-phase task and dependency check | Give that specialist all corresponding phase guidance and links at the same version |
| `update.md`, `handoff.md`, `references/ledger.md` | Reflection, plan changes, decisions and pending work | Run the relevant reflection when the decision changes, including a planning-only revision |
| `tools/context/packs.ts`, `phase-block.ts`, `ledger-block.ts`, `references.ts` under context | Selected phase text, work, handoffs, scoped ledger rows and stable sources | Put the material summary and its precise source within reach before a decision |
| `tools/crew/cloud-brief.ts`, `cloud-worker.md` | Remote assignment, phase, project sources and ledger | Carry the same essential knowledge within the existing remote brief and checked-out sources |

## Requested results

The guide lists what the user asked for in their words. The author compares the phases with that list and the conversation, before showing them and before saving. No tool checks the list and nothing refuses an edit ([why](ledger/decision-no-guard-on-plan-edits.md)).

A comparison or recommendation the user asked for is a `design` result. It can finish with evidence and "keep what we have", without a build or a new approval. Routine checks stay with the work they check.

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
4. In a second copy, replace the comparison with “Measure performance”. Remove the budget qualification from the phase while retaining it in the decision source. Verify that the existing specialist identifies the missing recommendation and the risk of applying the cap to the wrong option. A clean copy with enough information should receive no generic request for extra sections.

Check observable behavior through the selected candidate, using isolated local projects and existing host fixtures. Keep actual agent exercises distinct from rendered-input checks. Record which host and path were observed, including any unavailable live run. No real cloud provisioning, customer data or production traffic is required. These are acceptance examples for this feature, with no permanent new review round for users.
