# Phase 1 — Where a worker runs is separate from who it is

**Goal:** the crew can hold a worker that runs in the cloud, keeps its claim and takes no slot for it, and nothing behaves differently yet.

**Outcome:** nothing you'd notice; it makes sure the cloud can be added without touching how Claude and Codex workers run today.

**Files to touch:**
- skills/spec/tools/crew/rules/crews.ts, crew/rules/slots.ts, crew/rules/claim-holder.ts (new), crew/actions/close.ts, crew/actions/tick.ts, crew/settle-ended.ts, crew/claimant.ts
- skills/spec/tools/crew/rules/worker-life.ts, crew/actions/launch.ts, crew/worker-liveness.ts, runtime/liveness.ts, runtime/worker-host.ts
- skills/spec/tools/crew/worker-ports.ts, crew/start-request.ts, crew/prepare-worker.ts, crew/message-text.ts
- skills/spec/tools/runtime/identity.ts, crew/claim-evidence.ts, claims/rules.ts, claims/live.ts, claims/snapshot-status.ts, sessions/dropped-changes.ts
- skills/spec/tools/commands/crew/launch-worker.ts, message-worker.ts, give-up-worker.ts, worker-hosts.ts, crew-board.ts, preview-crew.ts
- skills/spec/tools/hub/schema.ts, crew/crew-store.ts
- tests/simulator/computer.ts, tests/simulator/checks.ts, tests/runtime-boundaries.test.ts

## Implementation guidance

Follow `technical.md` → *The worker row* and *Hosts*. First pin today's behaviour: saved copies of the Claude and Codex start requests, and a row saved
by 2.102.0 that still loads. Then take the decision "is this claim released?" out of `settle-ended.ts` as a pure rule, let the
simulator use it, and break it once on purpose: until then a green run says nothing about the worst mistake here, a running phase that is
freed. Then the host key, then the row's `cloud` field and who reads it.

In scope: the crew's comparisons, and the claims code that judges whose claim it is. Board sessions keep Claude and Codex.

This phase ships alone, before anything that can start a cloud worker. `SCHEMA` rises here (take the next number on main right before
merging), `WRITER` in phase 4.
`fast-spec-operations` ends at `SCHEMA` 13, so this phase starts at 14. This is the phase that can raise the real hub by accident: read
`ledger/gotcha-branch-tools-reach-the-real-hub.md` before running anything, and pass it on to every helper.
A separate `SPEC_HUB` alone protects nothing: trial runs need a copy of the project with a local bare remote.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

None yet.
