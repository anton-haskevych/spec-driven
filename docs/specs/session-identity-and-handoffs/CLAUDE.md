---
created: 2026-12-25T22:00:48-08:00
updated: 2026-12-25T22:22:05-08:00
status: draft
area: [codex, tools]
domain: [spec-workflow, runtime-integration]
scope: [bugfix, refactor]
related:
  - workflow-context: Its phase 2 owner retains the original handoff and approval. Coordinate context changes.
  - fast-spec-operations: Preserve its local saves, closing order and deliberate takeover rules.
  - codex-runtime-support: Retain qualified session and machine evidence.
  - cloud-workers: Keep the launch identity stable when writing for a cloud worker.
  - cloud-worker-choice: Its owner manages the dependency on our phase 1 release.
  - ship-completed-phases: Keep holds on claims and pending work.
  - overseer-delivery: Keep crew selection separate from display.
  - fast-reliable-crews: Preserve worker startup and status checks.
  - fast-reliable-commands: Local reads must stay independent of discovery.
  - one-board: Coordinate shared page changes without changing card ownership.
---

# Session identity and handoffs

**First release is [phase 1](phases/phase-1-handoff-notes.md) alone, PR A.** It restores safe handoff in the installed workflow. Before the first named crew start, select `--ship-alone A` and verify A targets main. Do not wait for any other phase. Review comes before implementation.

After A merges, the release owner uses [1a](phases/phase-1a-installed-recovery.md) to verify the authorized installed release and normal Codex handoff recovery with the original worker. Only then, with deployment confirmed, the release owner marks **1** deployed on the board and checks the result. The sole downstream wait is deployment of `session-identity-and-handoffs#1`. The cloud owner manages that edge.

## Work order

| Phase | Owner and result |
| --- | --- |
| [1](phases/phase-1-handoff-notes.md) | Handoff owner delivers safe notes and protects successors, including retries within one second. |
| [1a](phases/phase-1a-installed-recovery.md) | Release owner records installed recovery. Only the original worker continues its live handoff. |
| [2](phases/phase-2-claim-ownership.md) | Ownership owner keeps another computer's claim and branch intact through close. |
| [3](phases/phase-3-delayed-writes.md) | Sender owner carries the original author through retry and upgrade. |
| [4](phases/phase-4-pickup.md) | Pickup owner shows the right work and honors the person's words. |
| [5](phases/phase-5-board-visibility.md) | Board owner shows who is known and which files overlap. |

## Files

[Approved brief](product-brief.md) · [User experience and decisions](design.md) · [Technical contracts](technical.md) · [Board pointer](progress.md) · [Release boundaries](pr-opening.md) · [Code map](code-map.md) · [Ledger](ledger/INDEX.md)

Read the [caller evidence](research/2026-12-25-wave-1-session-boundaries.md), [recovery probes](research/2026-12-25-wave-2-recovery.md) and [fixture map](research/2026-12-25-craft-shared-cases.md). Follow [repository guidance](../../../AGENTS.md) and recheck callers against the current checkout. The plan grants no authority to implement, take claims, publish a plugin or start a babysitter.
