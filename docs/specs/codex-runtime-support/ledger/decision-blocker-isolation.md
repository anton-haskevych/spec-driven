---
kind: decision
applies-to: [general]
created: 2026-12-12T19:12:00-08:00
---

# Decide within delegated authority and isolate the smallest blocker

Anton approved the split into [shared capacity](../phases/phase-3ga-shared-worker-capacity.md), [native start](../phases/phase-3g-start-one-joined-codex-crew.md) and [autonomous decision-making and blocker isolation](../phases/phase-3gb-autonomous-decision-making-and-blocker-isolation.md). The goal is to make every safe improvement possible while Anton is away. Preserve the approved outcome and existing approval boundaries.

## Decision policy

| Situation | Action | Three-minute window |
|---|---|---|
| Routine engineering work within scope | Decide immediately. Prefer a maintainable reversible choice. Record significant assumptions in the handoff. | None |
| Difficult design question within scope | Consult the independent council, evaluate the evidence and decide. Continue unrelated work throughout. | None |
| A choice Anton has explicitly delegated with an opportunity to intervene | Notify once with a recommendation, scope and deadline. Honor a valid reply. On expiry the overseer decides within that delegation. | Yes, for this choice only |
| A required human decision, changed scope, conflicting evidence or missing authority | Ask one precise question with a recommendation. Park only the affected work until answered. | Never |

Existing automatic permissions remain subject to their original conditions. This policy grants no new rights. Silence never supplies consent, bypasses a native prompt, satisfies a human-only gate, changes settings or authorizes publication, deployment or customer data migration.

## How to keep work moving

1. Identify the smallest operation whose result depends on the answer. Continue authorized, independent work immediately, including during notification and review. Do not wait three minutes before doing that work.
2. When the decision affects only part of a phase, finish and test the independent work. Use existing split, move, dependency and parking operations where supported. Preserve completed evidence, the question, ownership, gates and the original objective. Explicitly transfer dependent edges to the blocked part where needed. Never let a newly complete parent incorrectly unlock dependent work.
3. If the host is waiting inside a live turn, keep the reservation and worktree occupied. Do not move a live claim or assign that tree to a second worker. Keep other eligible lanes running. At a safe handoff, merge back completed work and release only through verified close-out. If safe splitting is impossible, hold the smallest existing boundary.
4. On a valid answer, refresh the plan, ownership, inputs and approvals. Unpark only the matching work, recompute readiness and resume once. Reuse accepted commits. Record what was completed, what the overseer decided and what still needs Anton.

For example, uncertainty over duplicate accounts can hold the affected migration rule and live migration while the worker builds the importer, validates synthetic data, prepares rollback and produces a dry-run report. The decision cannot silently expand into permission to modify customer records.

## Durable timing and native prompts

Use the existing question or run record. Bind the decision to its project, run generation, phase or task, question ID, material proposal and revision, and applicable delegation. Persist a single successful notification time and deadline three minutes later. Use an injected clock. On restart reuse the deadline. Never restart the timer on every tick or count time before verified notification.

At expiry, re-read current authority, replies and the exact outstanding decision. A recorded human reply wins before the decision commits. Use the existing conditional write to resolve once. Competing ticks, stale proposals, revoked authority, uncertain time or ambiguous delivery must not produce an automatic effect. Retain the decision and reconcile an uncertain send before any retry. Attribute an overseer decision to the overseer.

A spec decision and a host permission prompt are distinct. Offer the verified native session when human input is required. A waiting flag identifies attention only. Invalidate stale routes on disconnect. Never replay an old answer or treat a cleared prompt as approval. If the current request cannot be established, keep that worker held and continue elsewhere. Automatic cross-connection answer forwarding is not a prerequisite for a new worker to start.
