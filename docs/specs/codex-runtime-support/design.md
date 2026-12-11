# One workflow across Claude Code and Codex

## How work moves

A spec identifies the work. The chosen host supplies a session. A claim protects a phase, and a handoff records what the next session needs. A session registration announces activity without claiming work. A switch starts a fresh session against the same durable project state.

```text
1 → 2 → 2a ┬→ 4 → 4c → 4d ──────┐      ┌→ 4a → 4b ┐
           └→ 2b → 2c → 2d → 2e ┴→ 2f ─┤          ├→ 3a → 3b → 3c → 6
                                       └→ 3 ──────┘
```

[Progress](progress.md) sets the preferred order among ready phases. Finish work in progress first. Prioritize hooks and fresh pickup for existing specs. Shared observation can run alongside this work. Phase 2f combines both paths. Phase 3 can proceed alongside planning and review after 2f. Phase 3a uses both managed launches and the fresh review flow. Phase 5 stays withdrawn.

## What each release permits

| User request | Behavior |
|---|---|
| “Do this named chunk” (2a) | Discover and verify the installed entry, thread and exclusive checkout. Work locally, commit a handoff and demonstrate fresh pickup. Say what remains local. |
| “Keep working on this spec” (4, 4c, 4d) | Bind the actual request, recall lessons before edits, validate changes and hand off locally. A fresh session recovers the named phase and waits for confirmation on resume. |
| “What’s Taras working on?” (2b) | Read the shared project, including file and board plans. Show owners, freshness and uncertainty. Looking leaves the shared record untouched. |
| “Take an available phase” (2c–2e) | First establish source-aware identity, then exclusive ownership and worktree safety, then compatible record writes. Test these independently before enabling the shared execution loop. |
| “Continue in the other tool” (2f) | Finish the current handoff, confirm publication and release, then let a new session read the plan and in-flight note. Preserve Stage A confirmation on resume and direct execution semantics. |
| “Plan this and get it reviewed” (4a, 4b) | Prepare and create together, then start an independent reviewer. Prove the full isolated cycle and authorized shared publication separately. |
| “Start 1 and 3” (3–3a) | Inherit the initiating host unless overridden. Verify each target and launch in its assigned tree. Preserve the existing behavior of spin-offs and interactive PR holds. |
| “Run the crew” (3b–3c) | Keep the same scheduler. Recover owned work after interruption, preserve capacity limits, respect approvals and stop only the workers this run owns. |
| “Is this release ready?” (6) | Report the tested hosts, versions, evidence, unresolved gaps and recovery steps. |

## Boundaries that stay fixed

- Share policy for selection, project overrides, approvals, validation, handoff, shipping and crew decisions. Native adapters own invocation, events, session discovery, delegation, launches and control.
- The record owns joined data. File-backed specs remain supported. A failed read does not authorize writing a second plan. Keep source documents and existing ledgers in place.
- An isolated clone has a distinct Git common directory. It can still point at the real origin. Guard shared writes, including PR synchronization and outbox replay. Read permission never implies permission to reserve, release or clean up work.
- Partial coverage can inform a display. Block any conflicting operation if ownership is uncertain. Recheck under coordination immediately before mutation.
- A local commit, a published handoff and a safe-to-close result are different outcomes. Report each from evidence. Keep in-flight state recoverable after failure.
- A plain session stays quiet. A Claude-only installation works without Codex. Use native updates and fresh-session recovery, preserving every existing feature.

See [technical contracts](technical.md) for enforcement and [release checks](pr-opening.md) for proof.
