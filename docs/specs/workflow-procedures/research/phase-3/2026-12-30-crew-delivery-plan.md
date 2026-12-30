# Phase 3: how the crew, PR and cloud instructions arrive (2026-12-30)

## What happens today

| Entry | Path | Gap |
|---|---|---|
| Codex, `spec "oversee-crew alpha"` or `oversee alpha` | `invocation.ts` → `crew overseer --spec alpha` → `showCrew` signals `oversee-crew` | Briefing and opening only. The agent opens `oversee-crew.md`, then one to three more guides |
| Claude, `/spec oversee-crew alpha` | `spec.ts context -` answers with the opening. The agent then runs `crew overseer`, which has no signal attached | The second call can't deliver anything |
| A PR sitter, typed or sent by a crew | `babysitPack` signals only when no phase of the group is open | Opening only. `babysit.md` is opened after |
| Codex `spec "babysit alpha …" -- <command>` | `hold` counts only as the exact third word | `HOLD` and `babysit alpha hold` pass without the hold. The pack shows both as held |
| A sitter that was launched with hold, asked without the word | `mergeRefusal` stops the merge from the worker's row | The pack doesn't show the hold |
| Cloud brief | `cloud-brief.ts`, one text for both providers | It carries the phase file's line on `phase tick`, and sends the worker to skills its machine may lack for preflight and council |

Sizes: Claude shows 30,000 characters of a command, else 2 KB. `oversee-crew.md` alone has 29,864, `one-spec.md` 14,448, `babysit.md` 18,062.

## Proposal

1. **`showCrew` names the role** it has just decided and hands it to the entry with the signal. Raw commands attach no signal and stay as they are.

   | What `showCrew` knows | Role | Files, in order |
   |---|---|---|
   | No crew, or a finished one | start | `start.md` or `one-spec-start.md`, then the common guide, then `one-spec.md` for a named crew |
   | This session owns it | continue | common guide, `one-spec.md` |
   | The chat a rotation started, or the owner is gone or handed off | succeed | `succession.md`, common guide, `one-spec.md` |
   | Another session still directs it, or nobody can tell | ask | `succession.md` alone. After a confirmed takeover the same call answers with `continue` |
   | Late, unsettled, of another crew, sessions unreadable | none | nothing |

   Workers or refills in the cloud add `cloud.md` at the end.
2. **Claude's two calls.** The first names the exact second one, `crew overseer --guide [--spec alpha]`, and nothing else to do. `--guide` attaches the signal in both entries. It is for agents, no person types it.
3. **Room.** The briefing is always shown. Procedure files follow in order while they fit. One that doesn't is named with "read it whole before you act".
4. **The common guide has to fit.** What is needed only at a later moment moves to `references/crew/`, with its trigger left in the numbered section: §4 the PR moment, §5 Needs you, the note file's format, and the tick lines that only follow an update. `one-spec.md` splits into start, running, and release or continuation.
5. **PR sitters** get `babysit.md` whole beside the pack on both hosts.
6. **One reading of hold** (`holdIn` in `context/request.ts`), for the pack and for commands after `--`. The spec's own name never counts. A sitter's saved hold shows in its pack too.
7. **Cloud brief.** `cloud-worker.md` says itself how to check the plan, brief the reviewers and review the result. The board's command line leaves the phase text.

First test: the Claude pair, `context -` then the call it names, for a paused crew with a successor. It fails today because the second call holds no procedure.

Kept: who may take a crew over, what a rotation transfers, who may launch overseers, how a restart is confirmed.
