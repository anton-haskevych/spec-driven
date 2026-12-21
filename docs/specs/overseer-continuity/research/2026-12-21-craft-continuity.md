---
date: 2026-12-21
wave: 3
lens: craft
slug: continuity
brief: product-brief.md
---

# Craft · Fitting continuity into the existing crew workflow

*Immutable companion to [the lifecycle trace](2026-12-21-wave-1-crew-lifecycle.md) and [continuation findings](2026-12-21-wave-2-continuation.md). Paths start at `skills/spec/tools/`. Candidate names indicate where responsibilities fit, not a requirement to create every file.*

## Placement and names

Use the crew's vocabulary. Rotation means a fresh conversation for the existing run. Handoff retains its current explicit stand-down meaning. Distinguish launch submitted, owner acquired and work resumed. Match named camelCase functions, PascalCase types and discriminated outcomes in `crew/overseer.ts:3–32` and `crew/run-authority.ts:38–67`.

| Candidate | Named exemplar and boundary |
| --- | --- |
| `crew/overseer-instructions.ts` | Pure selection of relevant instructions, audience, supersession and promises. Follow `crew/decisions.ts:23–38` for selecting current items. Notification fingerprints change on takeover and cannot serve as instruction IDs. |
| `crew/overseer-history.ts` | Private records in the common Git directory beside spec-board. Follow `runtime/handoff-history.ts:13–19,84–132` for safe paths and retirement. Keep the crew folder readable by older discovery and recovery code. |
| `crew/overseer-rotation.ts` | Eligibility and outcomes using the verdict style of `crew/overseer.ts:3–32`. Use run identity plus verified lineage, separate from replaceable controller revision. |
| `commands/crew/rotate.ts` if a separate internal operation is needed | Parse the selected scope like `commands/crew/continue.ts:39,100–109`. Extend `commands/crew.ts:22–51` and `runtime/codex/crew-request.ts:11–35` together. No new user command. Keep owner acceptance on the guarded ordinary start path. |
| `crew/rotation-recovery.ts` if recovery warrants its own file | Follow `crew/launch-recovery.ts:21–51` for reconciling the exact attempt. Limit the coordinator to pending recovery and preserve ordinary eligibility checks for worker starts. |
| `runtime/claude/overseer-launch.ts` and `runtime/codex/overseer-launch.ts` | Host-specific root transport following `runtime/claude/launch.ts:6–35` and `runtime/codex/ordinary-review.ts:32–90`. Keep the interface in the existing host family, `runtime/crew-host.ts:21–52`. Do not classify a successor as a worker. |
| `hooks/overseer-input.ts` if prompt capture needs its own adapter | Follow `hooks/context-budget.ts:41–55,85–96`. Check the two hook manifests, ordinary host entry, skill wiring and `runtime/codex/candidate.ts:41–62,105–118` together. Ignore unrelated sessions before reading content. |

Keep board facts in `commands/crew/transfer-context.ts` and host parsing in each runtime's `controller-history.ts`. Select guidance for both `commands/crew/launch.ts` and `commands/crew/tick-refill.ts` before rendering in `crew/brief.ts`. Use the existing worker-message path for active workers. Update the lifecycle, pause and ordinary native instructions together in repository `skills/spec/SKILL.md`, `skills/spec/oversee-crew.md` and `skills/spec/native-entry.md`.

## Reuse and test cost

| Opportunity | Smallest useful regression check |
| --- | --- |
| Share only expanding tail reads and incomplete-line handling in `sessions/usage.ts:13–24,39–66` (the file ends at line 66, correcting the wave 1 range). Keep host token parsers distinct. | Low. Extend `tests/sessions-usage.test.ts:19–53` and `tests/codex-hooks.test.ts:130–148` with oversized output and missing samples. Exercise actual ordinary binding and a neighboring unbound thread. |
| Keep pure instruction selection separate from private I/O. Reuse conditional writes in `claims/atomic-file.ts:11–54` with the private-directory checks above. | Low for supersession and audience tables. Temporary-file cases for conflicting writes, unreadable history, unsafe links, retirement and same-name recreation. |
| Share incoming root checks and ownership replacement from `commands/crew/overseer.ts:113–118` only if both paths use them. Preserve each path's eligibility check. | Medium. Reproduce the pending stop while ownership changes, the stop before first dispatch, a stale wake, and a later valid resume. Check state, effect counts and original assignments. |
| Reuse Codex root primitives directly. If another Claude caller needs UUID insertion, share command construction from `commands/launch.ts:67–69` and `launch/interactive-request-claude.ts:30–36` in `runtime/claude/launch.ts`. | Low for transport input, quoting, cancellation and lost acknowledgment. Real installed verification remains separate. |
| Share enrolled repository discovery in `crew/coordinator.ts:30–56` only if recovery needs it. Keep the ordinary grant filter intact. | Medium. Revoke a grant with an unfinished rotation, restart observation and verify no worker launch until permitted. Confirm drain and unrelated crew progress. |

Avoid a generic permissions framework, a second scheduler, a common conversation parser or a combined worker and overseer receipt. Keep the short send lock in `commands/crew/launch-control.ts:26–42`. Do not refactor all managed pilots to launch one ordinary root. The prompt can be standard while the selected evidence varies.

## Fixtures to reuse and gaps to fill

All paths in this table are under `skills/spec/tools/tests/`. Use typed factories. Run affected cases individually and together. Assert independent effects rather than prompt phrasing.

| Boundary | Reuse | Add only where missing |
| --- | --- | --- |
| Controller and scheduling | `crew-tick-fast.ts:21–43` crewTree and tickPorts, `crew-fake-deps.ts:9–36` fastCrewDeps, `crew-controller.test.ts:19–98,133–187`, `crew-scheduling.test.ts:18–66` both scopes and fake clock | Extend the current race tests. Observe actual guidance at send as well as targets. Use deferred promises for timing. |
| Knowledge and provenance | `tree.ts:12–30`, `handoff-history.test.ts:25–74,96–110`, `crew-run-store.test.ts:15–38`, `claude-pickup-authority.test.ts:16–45`, `crew-native-host.test.ts:91–118` | Synthetic human, peer, notification and delegated startup records. Put selection cases in `crew-overseer-instructions.test.ts` alongside `crew-decisions.test.ts`. Exercise recovery through `crew-overseer-command.test.ts:77–102`. No private transcripts. |
| Launch and receipt | `codex-worker-start-fixture.ts:71` startFixture for RPC shapes, `codex-worker-empty.test.ts:11–42`, `interactive-request-claude.test.ts:32`, `interactive-port.test.ts:31–107`, `crew-message-fixture.ts:23–92` and `crew-followup.test.ts:35–104` | Simulate the actual root response and receiver independently. Preserve worker-only fixture restrictions. Test lost replies and later steering without resubmission. |
| Repeated rotation | `machine-fixture.ts:16` enrolled, `crew-coordinator.test.ts:17–54,112–153` and `crew-overseer-command.git.test.ts:1–4` with `crew-ordinary-git.ts:26–45` for a simulated socket | One scenario in `crew-overseer-rotation.test.ts` modeled on `crew-controller.test.ts`. Keep its builder local until shared. Follow two replacements with an active assignment, an early correction and a late stop. Check the destination, original worker, final owner and first action independently. |

Use fast fakes for decisions and isolated real boundaries for process, file and Git behavior. Keep Git dependencies in the existing Git suite. The relevant project lessons are `gotcha-fast-crew-tests-use-crew-fake-deps`, `gotcha-hook-payload-cwd-follows-cd` and `gotcha-find-project-dir-is-not-the-git-root` under `docs/specs/_ledger/`.

## Verification and decisions for create

Bun 1.5.0 passed incremental type checking, lint and 96 existing tests across crew-controller, crew-overseer-command, crew-followup, crew-coordinator, codex-hooks, hooks-context-budget, skill-hook-wiring, codex-worker-empty, settings and playbook. The separate wave 1 probes found gaps despite this baseline. No rotation implementation or installed acceptance is claimed.

Settle during design: direct transition versus an internal command, which event records an instruction and how gaps are reconciled, trigger headroom and degraded behavior, private retention, and which component confirms the first permitted outcome after a switch. Choose the smallest arrangement that recovers a failed transition without reopening a pause. Test each host through its ordinary installed caller before claiming support.
