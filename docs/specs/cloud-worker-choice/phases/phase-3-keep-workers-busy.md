# Phase 3 · Keep the same cloud across refills and takeovers

**Goal:** Apply the same provider choice to every new worker on a standing request, including unattended passes.

**Outcome:** Tell a crew once which cloud to keep busy. Later workers follow that request even after a pause or a new overseer. Changing the choice leaves current work alone.

**Files to touch:**

Relative to `skills/spec/tools/`.

- commands/crew/{start-crew,crew-board,preview-crew,cloud-filling,tick-crew,tick-selection,show-crew,background-ticks}.ts
- crew/{crew-store,last-look,closed-work}.ts, crew/rules/{crews,refill,slots,cloud-run,cloud-destination,cloud-places,worker-life}.ts
- hub/{schema,open,change}.ts, core/background-env.ts if required by the verified account binding
- tests/{cloud-refills,cloud-filling,cloud-arrivals,cloud-destination,hub-cloud-writer,hub-open}.test.ts, tests/simulator/filling.test.ts, ../oversee-crew.md and current crew references

## Implementation guidance

Use [the storage contract](../technical.md#storage-and-recovery) and [the examples](../design.md). Start from the single-phase caller. A positive count or `--cloud` is a fresh cloud request. The latter has no cap. A takeover without cloud options inherits the existing policy. A zero count leaves issued workers alone. Older count-only policies remain Claude until changed. Make a same-count provider change visible in the saved look and recheck it under the existing send gate.

Exercise both real picker paths with injected providers. Start two Codex Cloud workers from Claude Code, finish one, pause and resume with another overseer under a different profile, and watch the next fill use the original Codex profile. Reverse the providers. Change provider between selection and send. Assert a stale attempt cannot be issued and an issued one cannot be redirected. Extend phase 2’s failure case to a standing policy, including a pending move when refills stop.

Count both clouds toward one standing limit. Simulate a failed start on one provider while the other succeeds. Its success must neither clear the first provider’s cooldown nor inherit it. Prove a Codex-only refill makes zero Claude usage calls. Compare the read-only preview with the first tick on identical evidence when a requested move takes the last opening. Keep a writer 5 coordinator connected while B saves its first Codex refill with no worker. Verify the older coordinator cannot refresh Claude usage or issue a start. Recover the same protection after losing writer metadata.

Use the existing simulator mutation check for changed rules. Verify normal launch, wait and takeover on a local-only crew never contact either cloud. Show the provider on the current crew and on individual rows when they differ. Remove the temporary refusal only when the stored choice is used end to end.

## Deliverables

The tasks are on the board: `phase tick cloud-worker-choice 3 <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

The [recovery research](../research/2026-12-25-wave-2-codex-turns-and-recovery.md) explains why re-deriving the choice on each tick breaks takeover. A new provider must never be a migration of running workers.
