---
cloud: false
---

# Phase 1a · Implement Codex Cloud against the shared host

**Goal:** Implement only Codex-specific operations and evidence handling behind the host boundary proven in phase 1. Prove the smallest real Codex round trip before enabling selection.

**Outcome:** One disposable Codex Cloud worker exercises the same workflow as Claude. It uses cloud time and a temporary branch. Normal launches stay unchanged.

**Files to touch:**

Relative to `skills/spec/tools/`.

- runtime/codex/cloud-host.ts (new), runtime/codex/cloud-turn.ts if required, commands/crew/worker-hosts.ts
- runtime/{worker-host,liveness}.ts, crew/{host-traits,worker-ports,worker-liveness,cloud-brief}.ts, crew/rules/{crews,start-fate,worker-life}.ts
- crew/actions/{start-session,launch}.ts, tests/crew-fake-deps.ts, tests/codex-cloud-host.test.ts (new), shared contract cases from phase 1
- crew/{watch-crew,watched-workers,last-look,tick-step,crew-store}.ts, crew/rules/{worker-need,cloud-times}.ts, commands/crew/{tick-crew,show-crew}.ts and tests/simulator/cloud-launch.test.ts
- runtime/package/candidate.ts and repository knip.jsonc only for new assets or standalone entries

## Implementation guidance

Read [phase 1](phase-1-cloud-hosts.md), [the shared contract](../technical.md#shared-behavior-before-codex) and [CLI evidence](../research/2026-12-25-wave-2-codex-turns-and-recovery.md). Run locally because the trial needs the user's cloud client. Implement the second host with a scripted stream and the same behavior cases as Claude. Keep the normal picker on its current destinations. Register the fourth key with its exhaustive consumers.

Exercise split events, an ID followed by disconnect before acceptance, an approval wait, a busy reply, an idle resume and an interrupt. Validate the original session for every outbound action. Prove that a stale receipt cannot overwrite a new attempt or start a second worker. Keep the existing rotation caller working. If the contract needs to change, demonstrate the missing behavior through both implementations and keep policy in the common path. Pause after the ID with acceptance still blocked, read the receipt independently, then lose the launcher. Run the approval wait past the arrival deadline through the simulator and recover the same thread. Check exactly one issue.

Before committing to a long-lived process, use one isolated Codex Cloud thread in a prepared environment for this plugin repository. Use only the trial's unique branch, a harmless change, one parked question and a numbered answer. Establish a known base, fetch the expected branch, push arrival and question, and verify the answer reaches that same thread and gets acknowledged. Confirm the final change can be carried locally. Exercise disconnect and a targeted interrupt on a disposable turn in the same thread. Record whether the remote turn continued, which credentials the provider supplied by capability only, and whether a session reference survives losing the client.

Include late approval visibility in the client lifetime decision. With injected events after acceptance and during a numbered reply, verify one actionable notice on tick and wait, then a wake on resolution without a push. Keep the same thread, preserve explicit stop deadlines and reject stale turn events. Record which signals the trial actually establishes. If approval cannot be observed after disconnect, keep that route gated until the owned client or another verified native signal can supply it.

Record the redacted observations in phase research. Keep IDs or receipts needed for cleanup private. Remove only the trial's unchanged remote tip after preserving its evidence, end the trial, and independently check for leftover activity. If a push, permission or stop fails, record the exact boundary and hold dependent work that needs it. No live CRM phases or real crew claims. A failed test against the provider is a finding, never a reason to build a second scheduler.

## Deliverables

The tasks are on the board: `phase tick cloud-worker-choice 1a <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

Use the existing simulator for the common lifecycle. A real provider trial is separate from the automated gate. Do not introduce a background service just to parse a stream.
