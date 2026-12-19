# Fast, reliable parallel crews — technical contract

Use the [incident analysis](research/2026-12-18-wave-1-crew-evidence.md), [verified boundaries](research/2026-12-18-wave-2-recovery-boundaries.md), [fixture map](research/2026-12-18-craft-reuse.md) and [action matrix](research/2026-12-18-worker-evidence.md). Baseline 2.95.0. Below, tool paths start in `skills/spec/tools/`. This is a target design. Keep changes inside the existing command families.

## Ordinary handoff

```text
Claude job / Codex turn → host observation → shared closeOut
                                                ├─ crew check → report only
                                                └─ crew tick  → revalidate → retire → refill
```

Reuse the current command inputs and the existing `CloseOut` result and report channels. Extend the gatherers with only facts they cannot already express. For an internal decision, retain:

| Fact | Meaning |
|---|---|
| Assignment | Repository, run, generation, launch key, host and native identity, original request, phase, checkout and branch. Resolve session and turn when available. |
| Activity | Preparing, send uncertain, running, waiting or stopped with cleanup evidence. An idle tab alone proves no worker cleanup. |
| Work | Current plan and task evidence, starting and current heads, local changes, relevant test results, questions, holds, handoff and continuation intent. Distinguish partial, delivered, disputed and unknown. |
| Delivery | Required destination, verified commit and publication, or unresolved changes with reason. Respect different file, board, lane and independent PR paths. |
| Ownership | Current controller, local and remote claim identities, worker reservation and any competing writer. Capacity, target eligibility and shipping authority are separate outcomes. |

Use typed results carrying the evidence source and missing fact, rather than one success boolean or an overall confidence score. Derive the human summary without reparsing it. Reuse information in the same observation. Recheck the facts that protect each subsequent effect. No new global status store.

1. **Observe.** In `runtime/codex/native-crew.ts` stop using the presence, number, position or exact text of final answers as ordinary termination or release evidence. Preserve verification of the original assignment, latest host activity, shutdown and matching worker during confirmation. Preserve the separate semantics of explicit receipt, approval and review callers of `worker-observe.ts`. Split a strict consumer from ordinary reading only if still used. Eliminate dead branches when callers disappear. Helper results and helper liveness are separate. A later active or unrelated turn cannot be attributed to the old worker. A later message alone cannot disprove a saved result.
2. **Gather.** `crew/close-out-run.ts`, `lane-close-out.ts` and `worker-progress.ts` use current board tasks or file progress as applicable, actual remote ancestry, required merge-back, checkout cleanliness, holds and handoff evidence. Verify the assignment’s delta. A previous handoff on the branch, a subject prefix or a task count alone proves nothing about this attempt. Honor evidence-only work and intentional note clearing. Preserve and explain required failures. Never infer test success from absent output.
3. **Remove the grammar.** Delete ordinary checks for the exact `Crew:` line, final-message location, stopped-server wording and counts. Claude transcript and Codex text remain advisory. Derive pending decisions from questions and parks, readiness from dependencies and PR groups, delivery from the project gates and actual state. Preserve discretionary notes for humans. Keep explicit continuation in the existing worker handoff path, scoped to this attempt and current phase. Where missing, carry a single optional same-phase intent with the handoff, not a replacement report format. Absence means normal selection. Retain old text as a hint only. Do not start a PR from text.
4. **Distinguish pickup from delivery.** Delete `preClaimRefusal` shell allowlisting. At the trusted pickup boundary persist a minimal outcome tied to run generation and launch key, with checkout and original phase evidence. Reuse a bound receipt when possible. If a separate fact is needed, keep one local attempt-scoped record under the existing crew directory, updated conditionally. A proven initial pre-effect refusal is eligible only after verified stop, unchanged checkout and phase, and no claim or external effect. Mark entry to a possible effect before it occurs, including claim take. A later refusal may never downgrade that fact. Missing history on an older worker means reconcile actual progress, not “never started”. Do not require shell history to prove safety.
5. **Retire.** Partial handoff may release for continuation without completing a phase. Missing evidence holds only affected actions. Preserve existing logged decisions and real user questions. Stop repeating “hand off now” for an unchanged formatting complaint. Distinct missing facts, such as a retained claim and missing documentation, appear together.

Use the existing continuation queue. A repeated note from a new attempt can carry different intent. If stored with the note, preserve attribution and intent through `plan/ops/phase-state.ts` equality and `plan/docs/phase-doc.ts` readback. Keep file handoffs and deliberate note clearing usable. Reconcile before picking and checking completion. Consume on confirmed dispatch or retire a proven obsolete request, including completion elsewhere. Keep temporary holds and failed reads pending.

An assigned worker can request priority for its unfinished phase with `claim release <spec> <phase> --continue`. This is an option on the existing agent step. The local attempt record in the crew’s briefs directory ties intent to the assignment and checkout head. A normal release leaves selection to the board. A retained claim, unresolved question or changed head takes precedence.

## PR delivery

Derive outstanding delivery for each group from the current layout, published tasks, required handoffs, PR records, active claims and outstanding launches. Reuse the existing pending final PR marker and retirement recovery where helpful. An event on the last lane is insufficient. On every relevant tick, including after restart, recover a missed notice. When E closes while a receipt for F or G is uncertain or recovered, keep the independent assignment intact and preserve A–E delivery. An unresolved launch that could affect the same PR still holds it. Reconcile an existing or uncertain babysitter before requesting another. After the final merge use the recorded delivery of the lanes and continue the remaining groups. Do not reopen a delivered PR.

Reuse the per-group decision in `crew/completion.ts`. A failed list and a PR outside the first 100 results can both look absent. Use recorded identity and targeted `prLookup` where necessary, including at open. Until resolved, avoid another launch, push or create for that group. Verify an older held PR, a failed lookup and a confirmed absence separately.

A notice only identifies work ready for the PR gate. The assigned opener verifies the project checks against the actual head before opening. Reuse current evidence from the preparing worker or CI. Run missing checks in the PR checkout. A task SHA, a gate definition or a shared checkbox cannot prove a pass. Keep a failed or unknown result scoped to its obligation. A clean partial handoff can still continue. Compare held, failed, stale and passing heads with identical handoff text and preserve the existing approval rules.

## Launch and admission

```text
eligible → starting → worktree + brief prepared → durable dispatch intent → host send
             └─ proven no send → cancel exactly once                         │
                                   receipt confirmed ←───────────────────────┤
                                   outcome unknown  ← lost acknowledgement ──┘
```

- Reuse `starting`, `outcome-unknown`, existing host receipts and the launch key. Keep checkout selection protected during preparation. Record intent immediately before the first host action that could create work. Move fallible brief construction earlier. A thrown preparation error follows the same exact-row cancellation as a returned failure. Do not construct a second launch history.
- For an interrupted preparation, prove the original launcher cannot still send or mutate the tree. Bind launcher identity to the attempt where needed, using host, process start and existing writer token for positive identification. A PID, age or missing roster entry alone is insufficient. Compare the exact row and generation before removing it. Preserve all tree changes. Distinguish old rows without evidence.
- In `crew/reservations.ts`, cancellation obtains scope from the expected row even when the replacement is absent. Retain whole-document compare-and-change, sibling continuity, target uniqueness and machine caps. Do not authorize generic deletion of an uncertain send. An absent receipt after possible dispatch demands reconciliation against the original host request. Retain any partial native identity and verify it before adoption. A matching receipt with a missing run entry repairs that entry once.
- Use parsed action scope at `runtime/legacy-writer.ts`, `crew/pickup-scope.ts` and `workspaces/coordination.ts`. Include the repository, affected specs and phases, shared paths and dependent work. Permit verified disjoint edits and launches in either order, including admission, bind, cancellation and receipt. An unrecognized old writer, migration, same checkout or conflicting target retains exclusion. Keep Git’s own conditional publication. A changed dependency invalidates affected selection before send. No blanket exemption for commands named `phase`.
- Cover both `commands/crew/launch.ts` and `tick-refill.ts`. Use the real selection for the advisory preview. Starting a known target directly cannot bypass the same protection. Share safety checks without requiring a fresh ready row for a saved resumption, a recorded answer passed to unpark or a current changes-requested review. Keep the original hold, branch and once-per-review identity. A free-form note grants no authority. A blocked candidate does not crowd unrelated candidates out of the available slots.
- Recovery must reach cancellation even after process death skips cleanup. Bind the writer marker to the proven unsent attempt. Follow the exact-match checks used for interrupted publication in `workspaces/coordination.ts`. Account for nested leases and child processes. Leave unrelated, replaced or uncertain markers intact. No directory sweep.

## Controller transfer

`crew overseer` observes. `crew start` owns transfer. Both existing skill routes accept ordinary intent and preserve the selected named or whole-board scope. A status read, preview, notice, wait or tick cannot retake an inactive successor.

- Follow Claude parked successors before testing idle. Distinguish a verified inactive holder from a busy owner, an unreadable inventory or a Desktop controller omitted by the daemon. Only inactivity verified against the exact owner permits automatic transfer. Honor explicit user override bound to the observed owner, such as an internal `crew start --replace <observed-id>` selected by the agent. Never make the user type an ID. A changed owner invalidates this request. Do not infer authority from a message relayed by a worker.
- Use the run file as the single ownership record. Serialize the final owner check and conditional replacement with affected controller effects. Preserve launch generation, runner, caps, start time, branch, hold state, tasks and worker assignments. A controller change is not a fresh run. Keep a controller revision independent of worker generation if needed to distinguish a returning owner. Missing revision on a compatible old record is the initial revision. Compare the observed incarnation, not just a display name.
- Carry the current owner and revision through wait, launch, retirement, pause, answers, phase edits and shipping actions done on behalf of the crew. Recheck at the mutation boundary. A late host receipt may be recorded against its original attempt but grants no further authority. Invalidate stale actions and make read-only displays explain who now owns the run. Keep independent actors independent.
- Recover plan, claims, run sections, board questions, branch and handoff before consulting available conversation context. Report unknowns. No new permission comes from a summary. Preferred path is within one host. When old binaries, another machine or host identity prevent exclusive control, retire or isolate the old actor with existing authority before effects. Preserve outstanding jobs and explain unresolved limits. A force request cannot rewrite opaque foreign reservations or make an incompatible old client obey a new check.

Before any named branch setup, include board-run reservations and uncertain sends in the scope check. Recheck scope at board admission and dispatch in the opposite order. Protect only conflicting work. Transfer alone preserves a pause. On an authorized resume restore the exact run to running before routing saved targets. Never fall through to another run. Consume saved entries individually after confirmed pickup.

Use `loadObservedBoardInputs` for pre-authority inspection. Run necessary PR sync only with current authority. A notice after a write cannot protect it. Check queued controller operations at replay or prevent them entering an unfenced queue. Reconcile uncertain prior effects, retain unsent work for the successor and preserve ordinary independent and worker replay.

## Publication and release

Use the authority from phase 3 and the verified handoff from phase 1. Manual check explains the result without changes. An ordinary tick may retire only its own exact stopped assignment. This is not a general controller permission to release another worker's claim.

1. Pin the starting point, actual handoff delta and required published destination. Prefer existing ancestry, PR and exact-content proof. If a teammate combined those docs with later edits, compute a clean three-way replay of the entire scoped change at its actual base. Require the resulting tree to equal the pinned destination. Check removed files and ordering. Never publish to test inclusion. Unsupported Git, ambiguous base, changes outside intended scope or conflicts leave a specific hold.
2. Verify shutdown, worktree, current required checks, outstanding decisions and publication. Match the controller, generation, launch key, worker, spec, phase and exact claim including checkout and origin. No live or unrelated owner can be displaced. Re-read the relevant tips and claim before the effect. A successful check grants no merge or deployment permission.
3. At ordinary take, retain the origin identity, exact local claim and confirmed remote object against the attempt where missing. Use the verified mirror result or an exact readback. A missing original cannot be reconstructed from current ownership alone. Keep the existing claim format. Use the remote lease in `claims/remote.ts` and exact local removal in `claims/store.ts`. Preserve pending intent before the first removal. Compare the remote claim object and then local contents. After a lost answer, establish the original effect before continuing. A different holder or changed branch stops recovery. Keep evidence until retirement and run update are confirmed. Repeat observations cannot release twice, resend a worker or consume a replacement.
4. Run selection again. Only start a successor on current readiness and capacity. Preserve other jobs. `1a → 2a` is a test case, never a hard-coded rule.

## Parallel startup

Serialize the last capacity decision through durable reservation. Reuse the first participant snapshot with `capacityFrom` while retaining live job inventory and final validation. Six remains the machine-wide execution cap. Respect smaller crew limits, independent claims, foreign work and separate babysitter limits. A verified stop may free capacity while the target remains protected.

Use bounded preparation outside shared critical sections. Use isolated inputs, stable priority order and the existing async runner for blocking subprocesses. Dispatch each prepared job independently of a whole-batch wait. Reuse the full participant snapshot for capacity and keep the target-filtered comparison for the final check. Refresh after a capacity recovery attempt. Do not start concurrent whole ticks. Commit individual attempts against current owner, generation and matching row. Serialize short run edits, reread latest sections and merge only the affected entry keyed by attempt. A sibling append cannot invalidate work or overwrite another result. Recheck ownership and conflicting claims before dispatch. A slow or failed sibling does not delay another eligible send. Stop selecting when capacity is actually exhausted.

## Command resolution

Resolve the selected installation from the loaded skill, never by sorting the cache. Keep shared argument parsing with the current host’s dispatch. A short named tick carries the same request, original scope, stage, target, hold and expected revision as the existing long invocation. Standalone requests can derive installed assets once. Existing assigned and continued work retains its pinned revision. Wrong host, missing path, ambiguous request or changed revision yields a targeted refusal before effects. Explicitly test alias handling and check result semantics even when exit is zero.

Use `bin/spec` only where the host exposes it and the package verifies it. Otherwise use the selected packaged entry directly. No global aliases, shell edits, new dependencies, install steps or changes to automatic updates. The earlier two-version experiment simulated path selection. Real discovery and rollback remain acceptance work.

## Contributor checks

Share a development-only structural check between the fast suite and targeted edit feedback. Limit findings to proven cases on changed plugin files. Show the path, line and suggested existing helper. Keep diagnostics bounded and deduplicated. Resolve repository identity from the checkout, not an arbitrary working directory. Do not invoke project-provided code from another project. Missing trust leaves the normal gate available. Keep runtime imports free of development dependencies. Test graph and execution independence behaviorally. Measure overhead before adding work on common hook events. No fixed timing threshold, permanent telemetry, new service or production package is needed.
