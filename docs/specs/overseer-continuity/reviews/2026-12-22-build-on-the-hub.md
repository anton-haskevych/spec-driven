---
date: 2026-12-22
spec-phase-at-review: 1 — Preserve instructions across handoffs (nothing started)
agents: [principal-engineer, integration-architect, adversarial-tester, code-quality-reviewer, prior-art-reviewer]
slug: build-on-the-hub
---

# Review — build-on-the-hub

*Source of record — do not edit. Actionable findings are applied to the spec and ledger by the review run itself.*

## Summary

The problem and the promises to Anton were right. The first version was not ready to build. It described safeguards in prose and left out the record that decides who is in charge, the commands that do the work and the place in the code for the rules. It also stood on run files, a takeover and a host interface that `fast-spec-operations` is replacing.

The persona council (Linus Torvalds, a SpaceX flight-software engineer, a DX professional, the founder who runs crews) said so first. Anton then decided that this spec starts after `fast-spec-operations` is finished. The spec was rewritten on that spec's hub, takeover, adapter, hooks and simulator, and became much smaller. The five reviewers read the rewritten version. All five said: fix, then proceed.

Their findings cluster in one place, the moment the overseer changes. The rewrite stored only the current overseer, so a message left in an earlier chat had no owner. The rotation table had no way out for a chat that starts and never takes over. And four things that differ between the apps had no interface.

## Forks put to the user

**When is the automatic switch built?** Asked with two options: after phase 2 of `fast-spec-operations` (recommended, automatic switching sooner), or after its phase 5, the hub. Linus' seat preferred the first. The SpaceX and DX seats and the session that planned the hub preferred the second.

Anton: "fully after 'fast-spec-operations'". Read as: the whole of this spec waits for the whole of that one, including the three parts that could have started early.

No graduation candidate touches this spec.

## Resolved by the synthesizer

- **The word is "rotate"** in code, "moved to a new chat" for people. The crew docs already say rotate. "Move" is taken by `phase move` and the hub's `moves` table.
- **`rotations` stays a table of its own** instead of a `workers` row. Every reader of workers would have to skip that row, and one per run needs its own index. The code that starts a session and settles a lost answer is shared, so there is one recovery.
- **The briefing is what `crew overseer` prints**, not a new command.
- **A replaced instruction is judged per reader.** A narrower correction hides the old one only for those it applies to. No refusal and no "remainder" to write.
- **A rotation that isn't finished after 10 minutes is cancelled**, in the hub first. A cancelled chat is refused from then on, so a new start is safe even if stopping the old one can't be confirmed.
- **No proof travels in the prompt.** The takeover compares session ids. A row that has no id yet is settled through `find` first.
- **Anton's words typed in an old chat of the crew count like words typed in the current one.** The history proves that a person typed them.
- **Claude Code before Codex.** Of the runs recorded in this project and in CRM, most have a Claude overseer.
- **An unreadable permission mode refuses the rotation.** A guess could grant more.
- **No hook work of our own for measuring.** `hooks/after-step.ts` runs after every step on both apps by then.
- **No second background recovery.** The old overseer is still there, and running the command again finishes or cancels.

## Findings

### Council, on the first version

| # | Finding | Severity | Signal | Verified | Applied |
| --- | --- | --- | --- | --- | --- |
| C1 | Built on interfaces another spec is deleting (Linus, SpaceX, DX) | critical | consensus | yes, `fast-spec-operations/technical.md` §2, §9 | Starts after that spec |
| C2 | A takeover loses a pause, and the new overseer can then neither pause nor hand off (Linus, SpaceX, DX) | high | consensus | reproduced on 2.99.0 in a fixture | Pausing is `runs.state` alone. Named simulator case. Reported to the overseer of `fast-spec-operations` |
| C3 | No record, states or types for the switch (Linus, SpaceX, DX) | high | consensus | yes | Table and transitions, technical.md §5 |
| C4 | "Ordinary boundaries" and the recording of decisions name no command (Linus, SpaceX, DX) | high | consensus | yes | Commands table, §3 |
| C5 | A missing size reading opens a new chat after every decision (founder, Linus, SpaceX) | high | consensus | yes, first technical.md §3 | Unknown is never due |
| C6 | "Current view" stored although it can be computed (Linus, SpaceX) | medium | consensus | yes | Computed on demand |
| C7 | Pure rules placed outside `crew/rules/`, where nothing checks them (SpaceX, DX) | medium | consensus | yes, `tests/runtime-boundaries.test.ts:72` | Moved |
| C8 | Today's reminder sends an overseer away at 500K, against 650K (SpaceX, DX) | medium | consensus | yes, `hooks/context-budget.ts:61` | Own line for the overseer |
| C9 | Many words for one thing, some already taken (Linus, DX) | medium | consensus | yes | Word table, §2 |
| C10 | Research sends workers to files that are gone (DX) | medium | unique-insight | yes, 9 of them | Said in §1 |
| C11 | Phase 3 was three phases, and tasks bundled many behaviours (Linus, SpaceX, DX) | medium | consensus | yes | Phases and tasks redone |
| C12 | What happens when Anton is away, writes in the old chat, or a switch keeps failing (founder) | high | unique-insight | yes, absent | design.md |
| C13 | Messages don't name the crew, unclear wording (founder) | medium | unique-insight | yes | design.md |
| C14 | The threshold formula has cases nobody needs (Linus) | low | unique-insight | yes, both worked examples give the same answer | `min(650_000, window - 32_000)` |
| C15 | A second recovery scan in the coordinator (Linus, SpaceX) | medium | consensus | yes | Dropped |

### Reviewers, on the rewritten version

| # | Finding | Severity | Signal | Verified | Applied |
| --- | --- | --- | --- | --- | --- |
| R1 | Former overseers are not stored. Messages not noted, the old chat and the title number all need them. One message id can't be a mark across several chats (principal F1, integration F1, adversarial F1, quality F1) | critical | consensus | yes | `run_overseers`, mark per chat |
| R2 | `human` in a Claude transcript includes our own launch prompt, and a message typed mid-turn has another shape (adversarial F2, quality F5) | high | consensus | yes: 4 of 4 launched sessions are `human` without `promptSource`. Queued messages are `attachment` rows | Rule per row shape, fixtures |
| R3 | A started chat that never takes over blocks every later rotation (principal F2, quality F2, adversarial F3) | high | consensus | yes, table had no row | Cancelled after 10 minutes |
| R4 | A note can mark a message the overseer never saw (adversarial F6) | high | unique-insight | yes | Every message is named, a skipped one refuses |
| R5 | "I passed your message on" can be untrue when the current overseer is idle (integration F2) | high | unique-insight | yes, `oversee-crew.md:70`, `fast-spec-operations/design.md:83` | The old chat sends one message to an idle overseer. Three honest texts |
| R6 | Per-app abilities have no interface (principal F4, quality F3, integration F5, prior art F6) | high | consensus | yes, `transfer-context.ts:52` shows today's branch | `OverseerChat` |
| R7 | The worker start always bypasses permissions, always adds a brief, and refuses `oversee-crew` (principal F3, integration F4, prior art F3, F7) | high | consensus | yes, `launch/background.ts:37`, `launch/request.ts:39`. Both apps do record the mode | Plain fields on the start request, sources named |
| R8 | Who is affected by a changed instruction is a second decision without owner, test or crash safety (quality F4, adversarial F7) | high | consensus | yes | `instructionChanges`, one change with the messages |
| R9 | "Absent" can be false while a launcher still runs, giving two chats (adversarial F4) | high | unique-insight | partly, today's lookup waits for the launcher | Running it again joins the open one. `find` must say unknown while a launcher may run |
| R10 | A takeover from an older version leaves a rotation that still grants control (integration F3, adversarial F10, quality F2c) | medium | consensus | inferred from the hub's rule that older sessions keep writing | The row names its overseer and counts only while that one is in charge |
| R11 | Title and time are a weak proof on Claude (principal F5, integration F7, quality F6) | medium | consensus | yes, `--session-id` is ignored with `--bg` | `find` first, then session ids only |
| R12 | The overseer of a paused crew is told to hand off (principal F6, integration F8, quality F8, adversarial F9) | medium | consensus | yes | One condition for rule and line |
| R13 | `crew briefing` repeats `crew overseer` (prior art F1) | medium | unique-insight | yes, `commands/crew/overseer.ts:30` | Command dropped |
| R14 | Rotations repeat the start and recovery of workers (prior art F2) | medium | unique-insight | planned code | Shared code, separate table, reason recorded |
| R15 | At least five hand-kept lists of crew commands, and a table in `commands/` can't be read from `runtime/` (prior art F4, integration F10, quality F7) | medium | consensus | yes | Data-only table in `crew/` |
| R16 | A long instruction doesn't fit the news lines, and an order there can be ignored (integration F6) | medium | unique-insight | yes, `fast-spec-operations/technical.md:194` | One factual line, and `crew instructions` prints them |
| R17 | `--note` stays a second way to pass on Anton's words (prior art F5) | medium | unique-insight | yes, `oversee-crew.md:15` | Rewritten in phase 2 |
| R18 | Instructions about a phase miss babysitters and split phases (adversarial F8) | medium | unique-insight | yes, `crew/brief.ts:6` | Reader is a spec with a set of phases |
| R19 | After a summary the count is low and nothing speaks (adversarial F9) | medium | unique-insight | yes | `SessionStart` with `compact` on Claude |
| R20 | An idle background overseer is ended after an hour (adversarial F11) | medium | unique-insight | yes, ledger of `dead-workers-never-block` | Part of the real trial |
| R21 | `runs` lacks a finish time and a rule for new ids (integration F9, quality F9) | medium | consensus | yes | Listed as needs in §1, sent to that spec |
| R22 | House title format, and the function that opens a tab is private to a command (prior art F3, F8) | low | unique-insight | yes | Format and move named |
| R23 | One reminder counter, one growing reader (prior art F9) | low | unique-insight | yes | Said in §6 |
| R24 | "Promise", `workers` and `replaces` unclear, files flat in `crew/` (principal F7, quality F9) | low | consensus | yes | Defined, renamed, subfolder |

## Rejected or unverified

- **Ship memory, worker guidance and the pause fix early** (Linus, SpaceX, DX, founder). Overtaken by Anton's answer.
- **Carry the scheduling grant over in the takeover** (Linus). Superseded: grants and witnesses go away with the hub.
- **Measure at `crew tick`** (SpaceX, Linus). Superseded: the after-step process exists on both apps by then and also covers long work between ticks.
- **A rotation as a `workers` row** (prior art). Not taken, reason above.
- **Require a `crew wait` at all times** (integration F2). It would undo routine scheduling, which lets an overseer be idle. The idle overseer is reached with one message instead.
- **Refuse a narrower replacement** (adversarial F7, as one of two options). Judging per reader needs no refusal.
- **`WorkerHost.start` and `find` behaviour** is read from a plan. Both are checked against the code in phase 1.
