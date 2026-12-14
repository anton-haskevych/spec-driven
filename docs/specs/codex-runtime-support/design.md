# One workflow across Claude Code and Codex

## How work moves

A spec identifies the work. The chosen host supplies a session. A claim protects a phase, and a handoff records what the next session needs. A session registration announces activity without claiming work. A switch starts a fresh session against the same durable project state.

## Parallel implementation

Use the phase files for implementation dependencies and [assignment priority](progress.md#assignment-priority) for every scheduling decision. An open phase now describes one session's result. The [release plan](pr-opening.md#installed-acceptance-by-group) keeps the broader installed obligations with each PR group. A completed implementation can remain private while an installed check is pending.

Follow [oversee-crew §7](../../../skills/spec/oversee-crew.md#7-one-spec). Assign one phase per eligible lane, targeting up to five Codex roots for this private run within the [machine limit of six execution workers](ledger/decision-execution-capacity.md). Count neither helper agents nor tool calls against those slots. Schedule phases touching the same code in one lane or sequence the conflicting work. If recon discovers an overlap, coordinate the order before either worker edits the contested area. The original phase owner retains responsibility for completing the behavior.

## One-session worker contract

**Source of truth.** Use the [crew brief](../../../skills/spec/crew-brief.md#launch-brief), [execute](../../../skills/spec/execute.md) and [handoff](../../../skills/spec/handoff.md) instructions from the verified checkout. Aim for one fresh session per phase. Give the owner the phase, outcome, lane, checkout, base, applicable constraints and any real conflict. The [code map](code-map.md#phase-starting-points) guides exploration. The owner follows the call chain wherever the outcome requires changes within the authorized checkout.

**Completion.** The same owner performs recon, preflight, independent code council, implementation, testing, commit and merge-back. Exercise the actual application caller and assert the observable outcome. Include necessary entry wiring, shared code, hooks, test registration and phase evidence. Test doubles may replace unavailable external systems. They cannot replace the application path being claimed. A direct helper test alone leaves the phase open. If public activation is separately gated, test through the highest permitted real caller, name that boundary and keep the [installed and public checks](pr-opening.md#public-delivery) open.

**Conflicts and exceptions.** If a phase needs a genuine prerequisite, an approval, or a safe stop under the canonical stopping rule, record the exact blocker, preserve completed work and hand back the unfinished phase. Use a narrower task only for a documented exception with a named remaining outcome. Arrange a continuation of that phase, never a routine second implementation pass. There is no standing integration worker.

**Merge-back and refill.** In supported spec-branch mode use [execute §1](../../../skills/spec/execute.md) before coding and [handoff §3](../../../skills/spec/handoff.md#3-commit) before close-out. The owner refreshes from the current spec branch, resolves conflicts, runs required gates and retries on a moved tip. The overseer checks that the result actually landed, then immediately fills the free slot from [the ranked queue](progress.md#assignment-priority). New workers start with the latest verified combined state. A tick or local commit alone cannot unblock dependent work.

**Current private port.** This spec stays file-backed. The [installed crew result](research/phase-6/2026-12-13-installed-one-spec.md) covers one provisioned disposable Codex project. Ordinary public activation remains gated. Use an independent root with a supported launch configuration. Verify delegation support once for that configuration. Skip per-root reviewer availability checks. Keep the normal independent recon and council steps. A failure to complete them must stop implementation and identify the blocker. No Claude calls, external pushes or public activation. The owner brings the latest approved local integration tip into its own clone, resolves and verifies the combined result, then supplies the exact base, tip and checks for serialized local promotion. Only a verified authorized owner may advance the private branch at the agreed boundary. If it moved, return the new base to the phase owner. Mark local-only results accurately. Keep inherited handoffs intact and recover them once. These temporary transport constraints leave phase ownership unchanged.

## Parallel paths to one usable crew

```text
3b      → 3ga (V) → 3g (T, also needs 3c, 3a, 3d, 2k) ─┐
2e + 3e → 3gb (W) ───────────────────────────────────────┼→ 3h (T)
3f + 2o ─────────────────────────────────────────────────┘
```

V and W were developed independently. V owns the shared reservation result from both launch paths. W owns the decision and safe continuation of affected work through existing question and attention handlers. Each owner tests its real caller with controlled external dependencies and completes its own merge-back. T integrates those paths in the crew. A missing or stale prompt blocks only the affected operation. No automatic answer is needed to start a worker. The [group gates](pr-opening.md#installed-acceptance-by-group) still govern activation.

Use [the decision policy](ledger/decision-blocker-isolation.md) to isolate work. Decide routine engineering questions now. When an explicitly delegated choice is subject to a three-minute window, persist the question and let the scheduler continue immediately. Park only a genuinely blocked piece, preserve its dependents and resume once its answer is current. The deadline cannot satisfy a human-only gate.

## Integration order

| Outcome | Pieces that must work together |
|---|---|
| One shared handoff | 2e task and 2j participation → 2k pickup. 2f note and 2l sync feed 2m publication. Combine with 2n merge-back for 2o close. |
| One recoverable worker | 3 delivery and 3b capacity → 3d real worker brief → 3e reconnect → 3f cleanup. 3a owns selection and 3c owns observation. |
| First usable crew | 3ga supplies capacity to 3g. In parallel 3gb isolates decisions. 3h combines both paths with 3f cleanup and verified 2o close for one refill. The [installed milestone](pr-opening.md#codex-overseer-milestone) passed within its private scope. |
| Expansion | 3i concurrent slots → 3j board-wide scheduling. 3k interactive PR → 3l owned babysitter. Combine 3l and 3j in 3gc for a continuing run before 3m unattended close. 2g–2i and 2p finish board coverage. |
| Planning and review | 4a → 4e → 4f → 4g for planning. 4b → 4h → 4i for review. 3n and 3o use the corresponding real outputs. |
| [Confirmation parity](ledger/decision-confirmation-parity.md) | 3gc includes the worker completion required for the crew. Independent corrections cover ordinary execution and handoff (2q–2t), questions and board operations (2u–2w), session launch (3p), ideas and planning (4j, 4l) and review (4k). |
| Final parity | Phase 6 remains open for installed compatibility, CI and public evidence. Phase 5 stays withdrawn. |

## User outcomes and prerequisites

| User request | Behavior |
|---|---|
| “Do this named chunk” (2a) | Discover and verify the installed entry, thread and exclusive checkout. Work locally, commit a handoff and demonstrate fresh pickup. Say what remains local. |
| “Keep working on this spec” (4, 4c, 4d) | Bind the actual request, recall lessons before edits, validate changes and hand off locally. Interactive resume stops at Stage A. Accept natural assent or a clear alternative chunk before Stage B. Direct execute already selects work (2q). |
| “What’s Taras working on?” (2b) | Read the shared project, including file and board plans. Show owners, freshness and uncertainty. Looking leaves the shared record untouched. |
| “Take an available phase” (2c–2e, 2g–2i, 2p) | First establish source-aware identity, then exclusive ownership and worktree safety, then compatible record writes. Test these independently before enabling the shared execution loop. |
| “Continue in the other tool” (2f, 2j–2o) | Record supported progress in the current turn. One handoff covers note, commit, permitted send or lane merge-back and verified release. Report local-only and uncertain results separately (2r–2t). |
| “Plan this and get it reviewed” (4a, 4b, 4e–4i) | Capture clear ideas once. Confirm the brief and real design decisions, prepare and create together, then route the requested fresh review. Resolve genuine forks and deliver agreed changes within policy (4j–4l). |
| “Start 1 and 3” (3, 3a, 3n, 3o) | Use the latest Next sessions menu. Launch each eligible tree once on the inherited or explicitly chosen host. Defer shared trees and report partial delivery without replay (3p). |
| “Run the crew” (3b–3m, 3ga, 3gb) | From one request fill eligible lanes, recover owned workers, verify handoffs and refill without another reply (3gc). Keep named and board runs separate. Pause prevents launches. Respect unresolved decisions and ship holds. |
| “Park this question” or “Apply this plan” (2u–2w) | Perform the explicit operation once. Bind answers to the right question and actor. Require explicit intent for fields, drops and sync. Looking never writes. |
| “Is this release ready?” (6) | Report the tested hosts, versions, evidence, unresolved gaps and recovery steps. |

## Boundaries that stay fixed

- Share policy for selection, project overrides, approvals, validation, handoff, shipping and crew decisions. Native adapters own invocation, events, session discovery, delegation, launches and control.
- The record owns joined data. File-backed specs remain supported. A failed read does not authorize writing a second plan. Keep source documents and existing ledgers in place.
- An isolated clone has a distinct Git common directory. It can still point at the real origin. Guard shared writes, including PR synchronization and outbox replay. Read permission never implies permission to reserve, release or clean up work.
- Partial coverage can inform a display. Block any conflicting operation if ownership is uncertain. Recheck under coordination immediately before mutation.
- A local commit, a published handoff and a safe-to-close result are different outcomes. Report each from evidence. Keep in-flight state recoverable after failure.
- A plain session stays quiet. A Claude-only installation works without Codex. Use native updates and fresh-session recovery, preserving every existing feature.

See [technical contracts](technical.md) for enforcement and [release checks](pr-opening.md) for proof.
