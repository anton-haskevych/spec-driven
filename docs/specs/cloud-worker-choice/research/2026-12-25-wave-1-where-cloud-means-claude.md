---
date: 2026-12-25
wave: 1
lens: implementation
slug: where-cloud-means-claude
brief: product-brief.md
---

# Where the crew chooses Claude

*Source of record. Preserve this snapshot for spec creation.* Checked main at 98b82565 (2.108.2). Paths below start in `skills/spec/tools/` unless stated otherwise.

## Verified

The four launches in the [incident](../../../journals/2026-12-25-codex-crew-cloud-launches-claude.md) followed the only available path. The [previous brief](../../cloud-workers/product-brief.md#L26) excluded Codex on a faulty premise. Even [0.179.0's CLI](https://github.com/openai/codex/blob/rust-v0.179.0/codex-rs/exec/src/cli.rs#L8-L28) exposes cloud options and [exec starts cloud threads](https://github.com/openai/codex/blob/rust-v0.179.0/codex-rs/exec/src/remote.rs#L122-L148). The retired subcommand was the wrong check.

| Request | Evidence and implications |
|---|---|
| One phase | `../oversee-crew.md:357–389` describes Claude only. `commands/crew/launch-request.ts:7–37` has a boolean. `commands/crew/launch-worker.ts:73–97` forces Claude for cloud even though `runtime/identity.ts:26–40` knows the requesting app. Local work already uses it. |
| Keep a crew busy | `commands/crew/start-crew.ts:32–79,109–117` saves a count. `commands/crew/crew-board.ts:125–150,172–175,204–226` independently chooses Claude. Coordinator ticks can lack the original session (project ledger `gotcha-a-real-crew-test-also-runs-its-coordinator.md`). Capture the user's choice when requested. Preserve it through omitted updates, rotation and takeover (`crew/rules/takeover.ts:34–60`, `rotation.ts:115–128`). |
| Move an active phase | `commands/crew/other-place.ts:27–78` saves only notes. `crew/closed-work.ts:54–75` and `commands/crew/cloud-moves.ts:9–26` resume or hold the move. A move needs its own destination even when the crew default differs. An existing remote worker must stay identifiable if asked for a different cloud. |
| Retry or change choice | `crew/last-look.ts:79` watches the count. `crew/rules/worker-life.ts:34–41` rechecks capacity at send. Neither detects a different destination at the same count. `commands/crew/tick-crew.ts:232–244` and `crew/rules/cloud-places.ts:14–25` allow local continuation on some failures. Distinguish ordinary local overflow from silently diverting a failed assignment. |

### Provider and storage

- `crew/rules/crews.ts:153–156,190–214` discards the provider when cloud metadata exists. `commands/crew/worker-hosts.ts:34`, `crew/host-traits.ts:24` and `runtime/worker-host.ts:134` know three destinations. Cloud work already avoids local slots and retains phase exclusivity.
- `hub/schema.ts:142–160`, `crew/crew-store.ts:18–34,89–105,129–146` persist a count, worker host and cloud/move JSON. Preexisting active cloud requests and moves meant Claude, including those issued in Codex. Preserve them. `hub/open.ts:47–49,74–83`, `hub/change.ts:75–82,212` fence older writers. Today's cloud minimum admits Claude-only routing. A new request can be persisted before any worker exists.
- `crew/rules/slots.ts:34–35`, `crew/rules/cloud-run.ts:34–63`, `crew/claim-for-worker.ts:23–43` separate the stable cloud claim, branch and provider session. `claims/snapshot-status.ts:20–33`, `crew/claimant.ts:19–21` and `board/cloud-rows.ts:16–22` cannot infer provider from a generic remote claim. Never infer Claude from a lost worker row.
- `commands/crew/known-limit.ts:15–24`, `runtime/claude/weekly-limit.ts:46`, `commands/crew/{launch-in-cloud.ts:44–56,crew-board.ts:128,cloud-ports.ts:127}` can start Claude to check usage. `cloud-filling.ts:24–38` combines that limit with project-wide failed starts. Isolate provider effects, cooldowns and links (`show-crew.ts:97–100`, `crew/cloud-standing.ts:18–22`).

### Launch through handoff

- `crew/actions/launch-cloud.ts:26–46`, `commands/crew/cloud-steps.ts:38–62` keep the claim on the Mac, prepare the phase tip and create a dedicated branch. `crew/actions/launch.ts:59–87` records uncertainty before sending. `runtime/claude/cloud-host.ts:14–46` uses Claude's terminal and session format. `crew/worker-ports.ts:92–109` and `crew/cloud-observer.ts:21–75` also assume Claude when reading branch evidence and addressing messages.
- `crew/cloud-brief.ts:40–59,74–103` bundles instructions without requiring an installed plugin. `../cloud-worker.md:7–22,61–110` would stop a Codex worker at the Claude-only environment check. Session reporting, transcript, attribution and setup assumptions also differ.
- `crew/rules/cloud-report.ts:44–55,79–119` reads task, state, acknowledgment and session trailers. `crew/actions/carry-cloud.ts:134–177` lands the tip before crediting work. `crew/actions/talk-to-cloud.ts:48–93` retries a numbered answer until acknowledged. `crew/actions/leave-cloud.ts:7–27` requests a final push. Local retirement and `runtime/claude/cloud-host.ts:60–61` cannot prove remote cancellation. `crew/actions/deliver-cloud.ts:41–67` and `commands/crew/cloud-ports.ts:134–159` protect late work.

## Reuse

Keep admission, local ownership, branch evidence, numbered replies, lease-checked return, capacity and recovery. Extend the actual destination and provider-specific start, messages, observations and output. Existing coverage in `tests/cloud-launch.git.test.ts:79–160`, `cloud-filling.test.ts:36–113`, `cloud-commands.test.ts:53–177`, `cloud-worker-claims.test.ts:93–116`, `hub-cloud-writer.test.ts:11–38` and `simulator/cloud-talk.test.ts:18–230` exercises one cloud. Add the two app defaults, both overrides, local-only, moves, later fills, lost replies, older data and zero wrong-provider calls.

## Neighbors

Installed `graph files` returned five open matches. All are related. No dependency on new work there.

- [cloud-workers](../../cloud-workers/CLAUDE.md) supplies the working Claude path. Its exclusion left Codex unowned.
- [dead-workers-never-block](../../dead-workers-never-block/CLAUDE.md) shares liveness. Preserve uncertain work.
- [fast-spec-operations](../../fast-spec-operations/CLAUDE.md) supplies hub and host contracts.
- [overseer-continuity](../../overseer-continuity/CLAUDE.md) shares takeover, stored choices and reporting.
- [workflow-context](../../workflow-context/CLAUDE.md) moves opt-in instructions and recovery pointers. Check the current guide location when editing `oversee-crew.md`, `show-crew.ts` or `cloud-filling.ts`.

Finished matches active-work-view, owner-split, oversee-crew-spec and oversee-one-spec supply existing surfaces only. CRM's team-cloud-setup owns that project's machines.

## Still open

Check the exact Codex thread, approval, environment, branch and interruption contract. Trace provider loss during failed fills, old writers and remote-only recovery. Distinguish what can be answered from source from what needs one isolated real worker.
