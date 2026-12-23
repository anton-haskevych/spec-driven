# Phase 5 — Workers and slots move into the hub

**Goal:** Runs, workers, slots and the queue live only in the hub.

**Outcome:** crews stop getting stuck on old notes, locks and half-finished launches, and specs no longer block each other's launches. Highest risk of the spec: restart all sessions after this release.

**Files to touch** (under `skills/spec/tools/` unless noted):
- `crew/crew-store.ts` and `crew/run-notes.ts` (built, no caller yet), `crew/move/` (new)
- `crew/*`, `commands/crew/*`, `commands/{claim,launch,trees,context}.ts`, `context/worker-startup.ts`, `trees/prune-guard.ts`, `plan/revision/assignments.ts`, `runtime/codex/{ordinary-crew,ordinary-work}.ts`
- `skills/spec/oversee-crew.md`, `crew-brief.md`

## Implementation guidance

Done: the stores with the simulator's steps on them (5.1) and the version gate (5.9). `research/phase-5/` has the map of every reader and writer, which of crew's 84 files go or stay, and what the council decided.

**Order from here.** Nothing is released before the last step, so the branch may hold both for a while.

1. **The move** in `crew/move/`, a folder a later release deletes: `technical.md` §8. A lenient reader of its own (don't import `run-state.ts` or `reservations-document.ts`, they go), a plain function from file texts and host answers to rows, and the steps around it. Fixtures from the real files of this repo and CRM with names, ids and paths replaced. **No command calls it until step 4.**
2. **Readers first,** one per commit, through one function that returns `CrewRun` and `Worker` and still reads the old files with the move's reader: plan revision, `trees`, closed work, wait, coordinator, Codex entry, the judging in the tick.
3. **Runs:** start, continue, pause, takeover, finish, then questions and notes.
4. **Workers and the queue in one commit:** launch, tab, `claim take` and release, message, close, Codex shutdown. The move is switched on in it. A tab in files and a launch in the hub would share a slot.
5. **Delete** what `technical.md` §9 lists with its tests, the `knip.jsonc` entries of phase 4 and 5, and `SlotQueue.tail`.

**Rules that are still missing.**

- `claim take` needs one rule, `enter`: my row (bind the full session id, note the claim), my tab, somebody else's, or none (`enroll`). A tab gets a `starting` row without a run before its terminal opens. It is settled by its session id, and it has 10 minutes instead of 2.
- Until phase 8 a claim is released under a hub lease named after it, taken only when no row occupies. The claims function of `crewStore` reports it as `releasing` meanwhile. Today the reservation's transaction covers that race.
- A question of a crew needs a command that agents call. Today the overseer edits the run file (`oversee-crew.md` §5).

The coordinator keeps its job but holds its turn in the hub. Any version may take over, and every command works without it. A running crew with an overseer has automatic starts, there is no flag for it.

`overseer-continuity` waits for this whole spec (`ledger/decision-order-with-overseer-continuity.md`). It gets a new `runs.id` for every start and `finished_at`.

## Phase-local notes

- **What the callers get from the ports:** `place` returns the branch and the launch facts too, `measure` what `build-launch-released.ts` measures today, `known` the short id of a Claude worker. The Codex entry finds its row by `thread` while it is `uncertain`, which replaces its wait for a receipt.
- *Continue phase* and *Stood down* follow from the last worker of a phase. *Handled changes*, *Scheduling decisions* and *Inspected plan* are `run_notes.seen`, `told` and `plan`.
- `sender` names the process that sends, as text. `isGone` has to be true only when that process and everything it started are gone, as `exitedPreparation` does today.
- Commands that only read skip the gate (`observation` in `legacy-writer.ts`). In a clone that wasn't moved they have to say so.
- **Dead today, delete without a replacement:** the non-automatic branch (`worker-authority`, `background-capacity`, `machine-accounting`), version-1 grants, *Pending final PR*, the reservation states `superseded`, `stopping`, `archive-pending`, `control-outcome-unknown`, and `heldPr`.
- `crew-members.json` goes here, so `clones` holds every known clone first. Phase 8 needs that list.
- Claims, the queue of unsent changes and the writer lease still live in files until phase 8. Commands that write them pass the version gate already.
- Update "Where state lives" in `AGENTS.md`.
- `hub/schema.ts` is at 3. No release has it yet, so its tables can still change without a migration.
- PR C's release note: running crews finish first, then all sessions restart.
