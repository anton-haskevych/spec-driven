---
date: 2026-12-18
spec-phase-at-review: 1 Decide handoffs from verified work
agents: [principal-engineer, integration-architect, adversarial-tester, code-quality-reviewer, prior-art-reviewer]
slug: crew-handoffs
---

# Review of crew handoffs and parallel delivery

*Immutable review record. Source baseline 12818d00, installed Codex entry 2.95.0.*

## Summary

Proceed with the eight phases after these corrections. Remove formatting vetoes first. Keep the existing worker, reservation and PR records. The main risk is losing the next action when a worker, controller or launch stops between two effects. The approved brief and worker matrix already separate those effects well.

The initial live record at `3829422f` matched all 36 task IDs and texts, eight open phases and seven PR groups. The three council seats reviewed v1. The five specialists reviewed the corrected v2 in batches of three and two due to delegate capacity. All returned fix-then-proceed. The graph has six related specs and no required predecessor. No graduation candidate or special playbook applied.

## Forks put to the user

None. The corrections preserve outcomes, existing holds, host support and release authority. No scope moves to another spec.

## Resolved by the synthesizer

- Rank eligible work 1 through 8 on the board. Keep D dependent on A+C, E on B+C and 8 on 6 within F. The ten original repeated file paths all follow those edges. Split additional shared callers by responsibility and refresh before integration. No new phase-wide waits.
- Start the named crew with F and G shipping separately. Verify the recorded layout before the first tick. Use the existing review hold for all three heads. Never count worker or reviewer availability from a static phase diagram.
- Test ordinary paths with controlled failures. Keep real Git for publication, process boundaries for overlap and separate installed acceptance. No new report grammar, general lock cleaner, scheduler, updater or approval step.

## Findings

Paths below start in `skills/spec/tools/`. P denotes principal, I integration, T adversarial, Q code quality and R prior art. Council seats are simplicity, failure and DX. Verified means checked in the repository or published plan. These are design risks and acceptance criteria. No live incident was recreated.

| # | Signal and source | Severity and verification | Evidence, consequence and disposition |
|---|---|---|---|
| 1 | Unique insight, synthesis | Medium, verified | v1 had no preferred order. `board/lanes.ts:55` applies `plan/revision/priority.ts:39–52`. Publish priority without making optimizations wait for completed fixes. |
| 2 | Consensus, P I | High, verified | `ready/build-order.ts:130–150` suggests only deployment targets. `crew/spec-branch-start.ts:43–54` keeps the first layout. A probe using the board edges returned no suggestions and all eight phases in the default PR. Explicit F,G left only 1–5. Put the choice in the first-start handoff. |
| 3 | Consensus, all council seats | High, verified | `commands/crew/tick.ts:101–112` and `tick-close.ts:40–79` can retire the last lane with no pending notice. A focused close-out probe with E done and the block set removed E with no notice. The control produced the final PR notice. Reconstruct outstanding delivery per group across restart and preserve uncertain siblings. |
| 4 | Consensus, all council seats | High, verified | `../execute.md:175`, `../oversee-crew.md:333`, `../babysit.md:57–61` leave a gap before opening the combined PR. `commands/gates.ts:13–29` lists checks and `plan/docs/task-evidence.ts:6–12` extracts a commit. Have the assigned opener verify or run missing pre-PR checks on each actual head. |
| 5 | Consensus, T Q | High, verified | `commands/crew/tick-ports.ts:56–59` drops failed reads, `pr/gh-lists.ts:6–19` caps lists and `pr/actions/open.ts:53–58` falls through on error. Reuse `pr/gh.ts:57–66` and `crew/completion.ts:29–43`. A missing sighting cannot justify a duplicate launch or push. |
| 6 | Consensus, simplicity DX P I T Q R | Medium, verified | `../SKILL.md:294`, `../native-entry.md:114`, `../oversee-crew.md:121–150,337` and `tests/crew-one-spec-wiring.test.ts:26` perpetuate the footer. A changes these now. A also owns pickup attribution at `runtime/legacy-writer.ts:81–92`, B the lease scope and C controller authority. |
| 7 | Consensus, T Q | High, verified | `runtime/codex/native-crew.ts:70–95,211–219`, `worker-shutdown.ts:59–61`, `worker-activity.ts:70–93`, `sessions/agents.ts:31–34`, `crew/tick-step.ts:18–23` and `crew/background-admission.ts:139–157` distinguish terminal states inconsistently. A failed agent produced wait in a focused probe. Exercise verified shutdown through confirmation for failed and interrupted workers and vary helper finals separately. Preserve required result checks. |
| 8 | Consensus, R T | Medium, verified | `plan/ops/phase-state.ts:68–81` treats repeated note text as unchanged. `plan/docs/phase-doc.ts:151–166` projects known fields. `crew/retirement.ts:16–44` consumes by title while `crew/completion.ts:51–53` waits on remaining intent. Preserve attribution through identical notes and reconcile obsolete intent even without another launch. |
| 9 | Consensus, all specialists | High, verified | `../oversee-crew.md:101–103,176–189,245–249,265–267` deliberately targets work absent from `crew/pick.ts:37–54`. `crew/scope.ts:39–49` hides a paused run from `commands/crew/launch.ts:17–23`. Reactivate only on resume before dispatch. Keep targeted review, answer and saved-work evidence distinct from a fresh pick. |
| 10 | Consensus, I Q R | High, verified | `workspaces/coordination.ts:53–69,185–232` cleans markers in finally. An abandoned writer blocks `crew/reservation-transaction.ts:73–80`. Bind recovery to that exact dead launcher. Test process loss with the marker present and successful readmission. |
| 11 | Unique insight, T | High, verified | `commands/crew/overseer.ts:79–83` sees launched workers only. `commands/crew/launch-session.ts:54–101` reserves earlier. Race named setup and whole-board admission in both orders, protecting pending sends before changing layout. |
| 12 | Unique insight, failure council | High, verified | `plan/pr-sync.ts:129–141` ends branch mode on final merge. `commands/crew/overseer.ts:49–57` runs setup before replacing ownership. Transfer an existing run without recreating A–E or colliding with unfinished F/G. |
| 13 | Consensus, I Q | High, verified | `commands/crew/tick.ts:78–84`, `tick-ports.ts:27` and `board/load.ts:83–88,179–180` allow PR sync during world loading. `plan/record-send.ts:62–69` and `record/outbox.ts:64–81,145–157` permit later replay. Use observational reads first and protect controller changes through sync and replay. |
| 14 | Consensus, Q R | High, verified | `commands/claim.ts:73–94,126–137` writes ordinary claims. `claims/remote-take.ts:41–53` loses the mirror SHA. `claims/managed-owner.ts:45–62` and `claims/release-recovery.ts:77–99` expect a different owner protocol. Bind original evidence at ordinary take and test conditional retirement against a changed origin and replacement. |
| 15 | Consensus, Q R | High, verified | `trees/place-system.ts:38–60`, `trees/acquire.ts:21–38`, `runtime/claude/crew.ts:14–18`, `launch/background.ts:13–18` and `core/run.ts:39–42,82–99` expose blocking calls and a whole-batch wait. Require a sibling receipt during stalled placement or send at the actual adapter boundary. |
| 16 | Consensus, P Q R | High, verified | `commands/crew/tick.ts:93–94`, `crew/stale-tools.ts:8–26`, `../oversee-crew.md:138` and `tests/crew-stale-tools.test.ts:5–13` redirect retained sessions. A cache probe with 2.95.0 and 2.96.0 returned the newer Claude dispatcher. Remove the redirect and exercise the next bound call on both hosts. |

## Rejected or unverified

No panel finding was rejected. The probes exercise existing decisions with controlled inputs. They do not demonstrate a production outage, installed upgrade, successful takeover, real launch overlap or release. Those remain implementation acceptance work. Capacity changed during review and an inventory read failed. Only the current ordinary entry can establish availability at launch.
