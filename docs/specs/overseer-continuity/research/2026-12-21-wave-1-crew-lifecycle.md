---
date: 2026-12-21
wave: 1
lens: implementation
slug: crew-lifecycle
brief: product-brief.md
---

# Recon wave 1 · What survives a change of overseer

*Immutable research for [Overseer continuity](../product-brief.md). Source revision 1f23909c, plugin 2.97.23. Paths below start at `skills/spec/tools/` unless noted. Three independent traces covered ownership, launch and instructions. The author checked budget delivery and reproduced two gaps with disposable fixtures.*

## Verified

### Detection

- `skills/spec/SKILL.md:18–26,112–120` and `skills/spec/oversee-crew.md:294–305` in the repository describe a manual restart after compaction. The Claude skill registers post-tool feedback. `hooks/context-budget.ts:8–49,61–71,85–96` warns once at 500,000 input tokens and repeats from 700,000 every ten calls. It is advisory and skips subagents. `sessions/usage.ts:13–24,48–67` uses the last usable Claude input plus cache counts, growing the tail on large results. These figures are existing policy, not proven rotation targets.
- **Correction to the initial hypothesis.** Codex has a parser, but ordinary oversight does not bind its budget hook. Root `codex-hooks/hooks.json:9–14` registers post-tool events. `hooks/codex.ts:33–74,125–148` requires scope before reading the latest input count in a fixed 256 KiB tail. `hooks/codex-scope.ts:48–69` binds local implementation pilots. Its only production caller is `runtime/codex/entry.ts:218–226`. Ordinary supervision goes through `codex.ts:37` and `runtime/codex/ordinary-crew.ts:71–88,163–171`.
- **Isolated check.** Using Bun 1.5.0, a disposable tree, stub runner and the fixture shape in `tests/codex-hooks.test.ts:34–48,130–142`, feed one synthetic token_count with last input 550000 to the real parser and a Bash PostToolUse event. Parser returned 550000. An unbound thread received no output. After binding an execute pilot, the same event returned the 550K warning. This checks the handler, not installed event delivery. Existing `tests/skill-hook-wiring.test.ts:12–25` and `tests/hooks-context-budget.test.ts:53–120` cover Claude wiring and reminders.

### Ownership and the first action

- `commands/crew/overseer.ts:32–51,54–86,94–118` separates observation, new-run setup and existing-run transfer. `crew/overseer.ts:9–32` checks host, liveness and parked successors. A busy root in the selected checkout must present a current observation. An unseen Desktop owner is not evidence of closure. Routine rotation has no right to force replacement.
- `commands/crew/controller.ts:16–42` serializes control changes. `crew/run-state.ts:102–133` changes the controller revision. `crew/background-admission.ts:36–46` keeps the original job generation. `crew/wait-project.ts:162–188` rechecks after waiting. Preserve these separate identities on both board and named runs.
- `commands/crew/pause.ts:14–23,43–55` stands down on formal handoff. `crew/run-authority.ts:15–25,61–96,98–131` ties pending stops and delegation to the current controller. Old grants become invalid. Version 1 authorizes a worker successor, version 2 routine scheduling. Neither launches an overseer. `commands/crew/scheduled-tick.ts:37–74` needs a witnessed valid grant. `commands/crew/tick-refill.ts:74–88` can establish scheduling through an eligible foreground pass. A claimed run alone says nothing about that outcome.
- **Reproduced pending-pause race.** In Bun, use `crewTree`, `fastCrewDeps` and two busy fake sessions as in `tests/crew-controller.test.ts:78–98`. Start a named transfer through the existing explicit replacement path. In the incoming caller's first liveSessions read under the controller lock, start the old owner's real setPaused call before returning the roster. Pending pause was true. Transfer succeeded, the pause returned controller changed, the new state was running and pendingPause was false although the marker remained. No actual worker launched. This demonstrates the ordering hazard in the existing replacement path. Test that a valid stop arriving during planned rotation wins before any fresh start, including after a lost reply.
- `commands/crew/tick.ts:90–111,144–163` and `commands/crew/launch-control.ts:11–43` separate long scheduling work from the short send check. `commands/crew/launch-session.ts:176–203` retains uncertain effects. `tests/crew-controller.test.ts:19–187` covers competing transfers, stale owners, in-flight operations, formal handoff, pause during reads and revocation separately.

### Starting a fresh conversation

| Surface | Evidence and limits |
| --- | --- |
| Dispatch | `launch/request.ts:26–39` requires a spec and rejects oversee-crew. `commands/crew.ts:22–51` and `commands/crew/launch.ts:17–43` expose crew operations and worker launch. `runtime/codex/crew-request.ts:11–35` validates scope. Ordinary Codex checks main checkout and current ownership separately. A new operation must cover both scopes without widening worker rights. |
| Claude | `runtime/claude/launch.ts:23–36`, `launch/terminal.ts:13–58,74–95` and `commands/launch.ts:53–73,113–122` provide quoted terminal launch. Terminal success is insufficient. `launch/interactive-request-claude.ts:25–92` binds a managed worker invitation, installation, session ID and initial input. `launch/interactive-request.ts:127–128` and `launch/background.ts:40` limit ID binding. |
| Codex | `runtime/codex/ordinary-review.ts:30–90` launches independent roots with separated instructions, destination tracking and links. `runtime/codex/worker-start-native.ts:83–128,141–186` verifies fresh history, cwd and turn. Even a failed turn can prove delivery. `runtime/codex/native-crew.ts:62–91,114–125` separately requires a busy root. `runtime/codex/desktop-caller.ts:65–101` proves only the caller. |
| Current coverage | `tests/launch.test.ts:96–167`, `tests/interactive-request-claude.test.ts:32`, `tests/interactive-port.test.ts:31–107` and `tests/crew-overseer-command.test.ts:54–146` cover pieces. None establishes repeated installed overseer replacement. |

### What a successor actually learns

- `commands/crew/transfer-context.ts:12–56` includes run text, uncertain board writes, current claims, plans, questions and handoffs, then the last 30 excerpts of up to 2,000 characters from the previous owner. Board scope can include unrelated claimed specs. Only run bytes are checked again. A later correction need not change those bytes.
- `runtime/claude/controller-history.ts:6–29` reads root user and assistant text, which can include relayed requests. `runtime/codex/controller-history.ts:5–22` omits delegation outputs. Neither preserves source item identity. A synthetic example from observed practice is a peer asking an overseer to implement work. Retain attribution and the original role. Never infer human authorization from a quote.
- `crew/decisions.ts:23–38` fingerprints open notices by controller. `questions/plans.ts:86–96` versions normalized answers. `questions/gate.ts:6–24` binds approvals to tasks. `record/outbox.ts:82–85,152` retains uncertain writes. None records the evolving mission, audience, superseded instructions, rationale and outstanding promises together.
- `commands/crew/launch.ts:43` and `crew/brief.ts:16–26` forward targeted notes. Automatic dispatch in `commands/crew/tick-refill.ts:121` passes an empty notes list. `runtime/codex/worker-message.ts:61–87,141–187` and `worker-message-receipt.ts:52–119` in that directory cover bound sends and reconciliation. A digest cannot reconstruct the text or prove compliance. Claude uses title-based messaging under repository `skills/spec/oversee-crew.md:43–45,177`. See `tests/crew-followup.test.ts:44–74,104` and `tests/crew-native-host.test.ts:91–118`.

## Reuse

Retain the existing run, ordinary scheduler, limits, assignment receipts, board answers and established transfer checks. Reuse host launch primitives at the root-session level. New work concerns early detection, durable scoped intent, a verified ownership switch and proving the first permitted action. Keep private conversation details out of shared project records. Applicable project lessons in `docs/specs/_ledger/` include `gotcha-transcript-usage-repeats-per-content-block`, `gotcha-hook-payload-cwd-follows-cd`, `gotcha-iterm-scripting-writes-to-whatever-tab-is-in-front`, `gotcha-a-registered-plan-runner-is-queueable` and `principle-fault-inject-a-gatherer-that-can-say-safe`.

## Neighbors

The graph reported six open overlaps. Their spec guides were checked against current callers. A file overlap does not imply an unfinished dependency. The board owns live status.

| Relation | Scope boundary |
| --- | --- |
| related · fast-reliable-commands | Keep bounded command recovery and original Codex message receipts. Its guide records completion. |
| related · fast-reliable-crews | Use existing explicit takeover, preserved workers and close-out checks. Planned rotation adds a distinct trigger. |
| related · overseer-delivery | Keep readiness, assignment and parallel worker launch semantics. |
| related · overseers-never-stall | Keep routine scheduling and fairness. This work replaces the conversation responsible for judgment. |
| related · safe-to-close | Reuse input accounting. Preserve existing advice for non-overseers. |
| related · ship-completed-phases | Preserve the run across a merge and respect independent release decisions. Recheck concurrent changes to the shared tick before edits. |

Finished workflow ancestors need no new dependency. The separate launch-oversee-crew backlog idea covers first launch from another session. It remains independent. No overlap assigns automatic conversation renewal to another spec.

## Still open

1. Identify dependable pressure signals and incoming instruction sources on ordinary roots, including missing hooks, long tool output and handoff-time changes.
2. Trace launch recovery before and after ownership changes. Locate who can drive recovery while scheduling is revoked and how to identify the actual destination on both hosts.
3. Bound storage, replay and worker guidance, including a pause arriving mid-switch, uncertain sends, legacy runs and a new run reusing a name.
