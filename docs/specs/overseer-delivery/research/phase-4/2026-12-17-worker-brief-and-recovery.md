# What a competition inventory worker received and why work stopped

December 17, 2026 · Follow-up to [parallel startup and feedback](2026-12-17-startup-and-feedback-recon.md). This records observations and the reasoning for the revised plan. [Technical contracts](../../technical.md#4-reliable-parallel-startup-and-crew-monitoring) and the live board govern execution. All CRM references below describe past incidents. They confer no control over a current run.

## The business problem

The inventory tells an operator which competition profiles need attention. It unlocks the NDCA preview and then reviewed publication. Missing ballroom dates matter to dancers planning their season. Hosting work can proceed separately. A schedule that looks correct but never gets an inventory worker to a claim delays the first useful outcome.

The original problem was irrelevant historical records blocking launch. Phase 1 restored launch in 2.93.6 (#91). Phase 2 delivered batch revision and priority in 2.94.0 (#92). Neither release addressed the complete path from assignment through continuation. A correct instruction to stop one-off infrastructure work could itself strand the next worker. A long generic brief could hide the rule protecting production data. Both make a person responsible for diagnosing internal mechanics.

Anton asked “Why can't we just provide all the tokens that would be useful to the agent?” and “Why cannot we just leave it alone?” about completed chats. He explicitly requested simplification, automatic recovery by default and deferral of 4f. His earlier priority, “I would prioritize reliability over speed,” still applies. The decision was to remove avoidable work while keeping engineering quality and existing authority intact.

## The context replay

CRM inventory 1a ran under 2.93.6 on checkout `a0a65d342e` with board v64 at `c181c61769`. The original command succeeded. The saved output contained 489 lines, 58,156 characters and 58,346 UTF-8 bytes. Its SHA-256 was `27f6ace16a5aa7f37e9b62902c87bb4010c2bb3ff2b0ebea7fe7c2c9ccdee704`. The tool estimated 14,587 tokens. These counts use roughly four bytes per token and do not measure billed usage or the model's context window.

The response seen by the worker retained the first and last 20,000 bytes. The omitted 18,346 bytes spanned parts of lines 236 through 393. That removed 9,314 bytes of design and 9,032 bytes of technical guidance. Both outer tags remained visible. The successful command and the model's shortened view were different things. The attempt to read again with a higher limit encountered a temporary workspace lock.

| Original material | Bytes | What matters to the inventory worker |
|---|---:|---|
| Technical contracts | 28,015 | Keep the operator boundaries, report format, replay and evidence identity. Later hosting, model selection and production cutover are separate work. |
| Design | 11,149 | Preserve the first calendar outcome and protection decisions. Later visitor journeys are available by reference. |
| Spec guide | 4,177 | Scope and release ownership matter. The draft header predates the active board. |
| Phase entry and four live tasks | 3,922 | Keep the complete assignment visible. Lines 80–83 contained all four tasks. |
| Project lesson pointers | 3,281 | Four recognized paths matched 47 lessons. The first 17 included staff clock-ins, account balances and lesson cancellations through broad globs. |
| Code map | 3,279 | The ordinary filename match found the CI row but missed the separate 1a / 8b coordination row. Preserve its instruction. |
| Ready set | 1,748 | Two ready phases and twenty waiting rows. The overseer needs the wider schedule. |
| Assignment, settings, ledger, playbooks, related specs, handoff and doctor | 2,775 | Keep the current constraints, decisions, blockers and authority. |

The design and technical documents alone accounted for 67% of the response. Some of the most important material, the operator contract on lines 369–373, disappeared. The extra words did not make the delivery more complete.

### Comparison using the same inputs

The 2.94.0 renderer reproduced the original output byte for byte using the v64 plan, original files and recorded surrounding status. With only the two stable documents linked, the illustrative result measured 19,275 bytes. The ordinary linked renderer produced 15,035 bytes. With the same surroundings, all 22 open code phases in the historical snapshot exceeded 40,000 bytes in crew mode and all fit in linked mode. These were rendering comparisons. They did not start 22 workers.

The [restricted worker trial](../../../codex-runtime-support/research/phase-6/2026-12-13-crew-groups-results.md#first-native-claim-and-worker-context) explains why full references were once necessary. A worker without separate file access needed them embedded. The ordinary Codex crew also sets `inlineReferences` in `runtime/codex/ordinary-crew.ts`. In `context/packs.ts` this one choice also controls the whole map, guide and inclusion of other board notes. By v66 (`5877320f02`, docs `f5da20f73b`), the crew renderer included the full 8b note for independent 1a. Turning the flag off globally instead left dependent Phase 11 without the 8b body. The worker's own 8b note remained available in both cases.

Preserve the [earlier coverage work](../../../faster-execute-context/technical.md). A link to frozen prose cannot recover a live task, queued correction, park or answer. A missing required source must remain visible. Change what Stage B asks workers to read as well as what the renderer prints. Moving every unconditional read to the next tool call would merely move the cost.

## What inventory needed

An illustrative opening made from the same sources took 7,747 bytes before follow-up reads. This excerpt explains its priorities. Neither the example size nor the 40,000-byte observation is a product limit.

> Inventory 1a, group A. Produce a read-only count of every organizer and a local report. Include protected and missing-source profiles. Keep the first calendar independent of AI accounts and AWS. Run the project startup checks before claiming. Coordinate collector CI selection with hosting 8b.

The four actual tasks were:

- **1a.1** Add a typed read-only inventory query with explicit coverage for managed, missing-URL and multiple-tour profiles.
- **1a.2** Wire the local collect command and write versioned, content-addressed evidence with no production mutation capabilities.
- **1a.3** Support resume and replay with scope checks, per-reference status and interrupted-write recovery.
- **1a.4** Render local HTML and machine-readable totals that reconcile every input, exercised through the CLI with offline fixtures.

Carry the critical constraints beside the task. Freeze the roster once by UUID and recheck protection before collection and resume. Keep an outcome for each organizer, including protected, no source, failed, partial, checked unchanged and checked with proposals. Keep evidence outside Git. Check hashes, scope and mapper versions. Reprocess corrected mappings in a linked run. Reconcile concurrent completed items once. Keep collection separate from content writes, mail, events and cache invalidation. Escape untrusted HTML, reconcile totals, preserve failure details and distinguish complete, failed and partial exits.

Show the affected files and relevant decisions. Refer to the spec's operator contract, process boundaries, evidence model, shared CI edits and release conditions. Read broader context in full when its scope requires it. Keep the earlier review and testing standards. New prompt quotas, mandatory summary files or a second retrieval service would add another maintenance burden.

## What stopped the next worker

| Case | What we verified | What the ordinary workflow should do |
|---|---|---|
| CRM 1a | A terminal refusal on the context reread, before a claim. Both worktrees existed. The original lock owner was not retained. A controlled overlap reproduced refusal during 8b binding. | Prevent the conflict. When an old attempt is provably over with no effects, release only its reservation and schedule a replacement without demanding a handoff. |
| CRM 8b, first worker | Three tasks done, handoff `4926e99055`, verified close-out and a new worker at 16:21 Pacific. | Preserve this working path. A finished worker can leave an unfinished phase. |
| CRM 8b, second worker | Four tasks done out of seven. Task 9.1 completed. The worker published `fdab341b70`, `c4e10d0e81` and handoff `1d4c0c6629`. The final report requested the same phase. | Continue partial 8b.3 with a fresh eligible worker. Keep 8b.4 gated. No automatic repeat of a paid rehearsal, deployment, cleanup or approval. |
| Plugin Phase 2 | All six tasks done, handoff `8187c176` reached the spec branch at `46bba8aa`, claim released. The worker still occupied its slot after unload. | Confirm the completed attempt from durable evidence. Free its slot independently of chat archival. Recheck the real B lane before assigning 3. |

**Steering.** The second 8b worker received the original assignment and four corrections in the same turn. They concerned ending the one-off AWS approach, using actual CDK, documenting caller coverage and automating cleanup. The recorded root, name, checkout, session and turn still matched. The normal worker completed its handoff. During inspection, `runtime/codex/worker-observe.ts` rejected a second user message as `unassigned input`. The catch in `native-crew.ts` reported an identity problem. Filtering just the follow-ups in a read-only replay let the same parser recover the final crew result. This isolated the cause. Preserve the messages in the real history.

**Unload.** For both CRM workers, the server still exposed the completed original turn but reported `thread not found` for background terminal listing after unload. The plugin treated the failed lookup as unresolved cleanup. The same class of failure affected the plugin worker. A failed lookup cannot prove termination. Collect the relevant shutdown evidence while available and use the saved handoff instead of making archival a condition of release. A genuinely uncertain writer still matters.

For old incident comparison only, the CRM controller was `01a28251-70ff-7da1-9056-6ba2f19f6e3c`, inventory `01a28673-b039-7e03-83ce-ac24e5999651`, and hosting `01a28674-5aa6-7cf1-8fdc-a34991d1b5b8` then `01a28686-4a37-7402-9ce6-7905f4053c83`. The plugin worker was `01a28672-7c5b-76a0-b3b3-63909be20a3e`. Never treat these historical IDs or old progress counts as current ownership.

## Where simplification pays

- **Startup.** The [original trace](2026-12-17-startup-and-feedback-recon.md#worker-costs) measured 42.1 seconds in five commands and 82.891 seconds elapsed. The second full read cost 4.625 seconds, an already-joined check 7.051 and the later push 4.586. The claim's save skipped hooks. Retain the required publication behavior. Never count an omitted check as a saving.
- **Refresh.** The Phase 2 worker obtained seven execution packs. The final six each repeated the same 21,033 bytes of design and technical material. The live work changed. Reuse current references within a session and load changes after a merge. A new worker gets its own complete introduction.
- **Scope.** The ordinary entry refreshes host state before dispatch. Even looking up a gate can inspect other registered workers. Claim loading also builds much of the board. Reuse one verified caller and relevant inputs for each decision. Preserve full checks when global state can change the answer.
- **Feedback.** In the existing fake clock, a worker already blocked at entry and a continuously failing roster each produced a heartbeat after 91 polls and 1,800 simulated seconds. A worker blocked on the second observation surfaced at 20 seconds. The earlier trace also missed an approval for over 23 minutes. A notification cannot fix an incorrect baseline or incomplete evidence. Fix polling first.

The 94 focused tests across 12 files passed on the 2.94.0 skill tree. The additional replays identified gaps beyond those tests. None proves a future fix. Extend the cheapest relevant case and retain ordinary installed entry, real Git and concurrency tests for the boundaries they protect.

## Decision on scope

Board v12 bundled the polling interval and optional earlier signals in 4.7. Revision 13 kept the cadence and removed events from active scope. Revision 14 transferred the remaining task to 4e and retired 4f from scheduling. Its [design](../../phases/phase-4f-wake-the-wait-early-on-relevant-changes.md) remains available. There is no active event implementation, shipping dependency or measurement quota.

Earlier suggestions included separate tools to inspect, release, protect, reconcile, retry, resume and archive. They would make the model administer the plugin. Keep verified recovery inside the existing wait and tick. Do not erase log history, indiscriminately remove locks or add a daemon. Removing all exclusion already lost a valid reservation during release and retake in the [original experiment](2026-12-17-startup-and-feedback-recon.md#why-inventory-stopped). Preserve the real invariants and simplify everything around them.
