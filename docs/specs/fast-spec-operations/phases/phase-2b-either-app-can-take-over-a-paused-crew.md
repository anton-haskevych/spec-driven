---
needs: []
pr: H
---

# Phase 2b — Either app can take over a paused crew

**Goal:** A person says "take over this crew", and it works whether Codex or Claude started it.

**Outcome:** you can stop a crew in Codex and carry on with it in Claude, or the other way round, by saying so. Low risk: only paused crews without workers move for now.

**Files to touch** (under `skills/spec/tools/` unless noted):
- `crew/overseer.ts`, `commands/crew/overseer.ts`
- `crew/run-authority.ts`, `crew/run-state.ts` (checked, changed only if a test shows a gap)
- `tests/crew-overseer.test.ts`
- `skills/spec/oversee-crew.md` (*Controller changes on either host*)

## Implementation guidance

The full story is in `docs/journals/2026-12-22-claude-cannot-take-over-a-codex-crew.md`, in the main checkout on Anton's Mac (not published). What a fix needs from it is below.

`whoseRun` (`crew/overseer.ts:13`) answers "different controller host" from the id's prefix, before it looks up any session. `transfer` (`commands/crew/overseer.ts:111`) then refuses every such problem, so `--replace`, `--from` and a recorded handoff are never considered.

Let the app stop being a reason by itself. The move is allowed when all of these hold:

- the person asked for it (`--replace`), or the old overseer handed off (`--from`)
- the run is stood down or handed off
- nothing is launched or reserved for it, babysitters included
- the machine and checkout match

Otherwise refuse. Name the app that owns the crew and the exact next step: `This crew belongs to a Codex session and phase 4 is still running. Pause it there, or wait for phase 4, then ask again.`

The safety half mostly exists. `transferOwner` writes a new `controller-revision`, so the old overseer's saved value goes stale, and a scheduling grant counts only while its `controller` still matches (`activeGrant`). Prove both with a test for each direction before adding anything.

Workers stay out because only a Codex session can close a Codex worker today (`crew/release-worker.ts:59`). Phase 2 removes that limit, and in phase 5 a takeover is one change to the run's row, with its workers.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

- Needs no other phase, so it can start now and ship as its own small release.
- `overseers-never-stall` phase 5 kept this restriction on purpose, to prevent two overseers on one crew. That protection stays. Only the app stops mattering.
- `overseer-continuity` leaves switching between apps out, so it is owned here.
- Never edit or move a run file by hand to get past the refusal.
